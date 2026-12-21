import WooCommerceRestApi from "@woocommerce/woocommerce-rest-api";
import { WooProduct, WooCategory } from "@/lib/woocommerce-types";
import { unstable_cache } from "next/cache";
import {
    WooUnavailableError,
    createSingleFlight,
    expectList,
    fallbackOutsideProduction,
    mustSurfaceOutage,
    productFromCatalogueOrApi,
    withRetry,
    wooRetryOptions,
} from "@/lib/woo-resilience";
import { featuredProducts, productsInCategory, promoProducts } from "@/lib/woo-catalogue";

// Ensure we always use the www version to avoid Vercel 308 redirects that break the API client
let wooUrl = process.env.NEXT_PUBLIC_WOOCOMMERCE_URL || "https://www.orient-relais.com";
if (wooUrl === "https://orient-relais.com") {
    wooUrl = "https://www.orient-relais.com";
}

// Initialize the WooCommerce API client (server-side only)
const client = new WooCommerceRestApi({
    url: wooUrl,
    consumerKey: process.env.WC_CONSUMER_KEY || "",
    consumerSecret: process.env.WC_CONSUMER_SECRET || "",
    version: "wc/v3",
    queryStringAuth: true // Force Basic Authentication via query string to bypass Apache header stripping
});

// ─── In-memory cache ──────────────────────────────────────────────
// Avoids redundant API calls during the same server lifetime.
// Next.js ISR (revalidate) handles cross-request caching.
const memoryCache = new Map<string, { data: unknown; expires: number }>();
const CACHE_TTL = 60 * 1000; // 1 minute (reduced for data entry phase)

function getCached<T>(key: string): T | null {
    const entry = memoryCache.get(key);
    if (entry && Date.now() < entry.expires) return entry.data as T;
    memoryCache.delete(key);
    return null;
}

function setCache<T>(key: string, data: T): void {
    memoryCache.set(key, { data, expires: Date.now() + CACHE_TTL });
}

// Les appels simultanés de même nature partent une seule fois vers WooCommerce.
const singleFlight = createSingleFlight();

// Hors production (build local, `next dev`), après un échec on n'insiste pas
// pendant une minute : un build lancé avec des clés factices ne doit pas
// multiplier les appels vers le site réel.
let pausedUntil = 0;

/** Appel GET à l'API WooCommerce : le seul point de sortie vers l'hébergement. */
export async function wooGet(endpoint: string, params?: Record<string, unknown>) {
    if (Date.now() < pausedUntil) {
        throw new WooUnavailableError("WooCommerce indisponible : appels suspendus hors production");
    }
    try {
        return await client.get(endpoint, params);
    } catch (error) {
        if (!mustSurfaceOutage()) pausedUntil = Date.now() + 60_000;
        throw error;
    }
}

function logAndRethrow(message: string) {
    return (error: unknown): never => {
        console.error(message, error);
        throw error;
    };
}

/**
 * Helper: decode HTML entities WordPress/WooCommerce returns in names
 * (e.g. "Najel &amp; Rhassoul" -> "Najel & Rhassoul"). Kept minimal since
 * the set of entities WP emits in names is small and well-known.
 */
function decodeHtmlEntities(input: string): string {
    if (!input) return input;
    return input
        .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)))
        .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&lsquo;/g, "\u2018")
        .replace(/&rsquo;/g, "\u2019")
        .replace(/&ldquo;/g, "\u201C")
        .replace(/&rdquo;/g, "\u201D")
        .replace(/&sbquo;/g, "\u201A")
        .replace(/&bdquo;/g, "\u201E")
        .replace(/&ndash;/g, "\u2013")
        .replace(/&mdash;/g, "\u2014")
        .replace(/&hellip;/g, "\u2026")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&nbsp;/g, " ")
        .replace(/&laquo;/g, "«")
        .replace(/&raquo;/g, "»")
        .replace(/&eacute;/g, "é")
        .replace(/&egrave;/g, "è")
        .replace(/&ecirc;/g, "ê")
        .replace(/&agrave;/g, "à")
        .replace(/&acirc;/g, "â")
        .replace(/&ccedil;/g, "ç")
        .replace(/&ocirc;/g, "ô")
        .replace(/&ucirc;/g, "û")
        .replace(/&ugrave;/g, "ù");
}

/**
 * Helper: generate a slug from a product name if the API returns empty slug.
 * Also decodes HTML entities in product.name / product.short_description.
 */
function ensureSlug(product: WooProduct): WooProduct {
    if (product.name) product.name = decodeHtmlEntities(product.name);
    if (!product.slug && product.name) {
        product.slug = product.name
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "");
    }
    return product;
}

/**
 * Le catalogue complet, chargé une seule fois et gardé 5 minutes.
 *
 * Tout le site en dépend : fiches, catégories, marques, accueil, plan du site
 * (SAV-2026-020). Une panne lève une erreur, elle n'est donc jamais mise en
 * cache : `unstable_cache` continue de servir le dernier bon catalogue.
 */
async function loadCatalogue(): Promise<WooProduct[]> {
    const cached = getCached<WooProduct[]>("catalogue");
    if (cached) return cached;

    return singleFlight("catalogue", async () => {
        const products: WooProduct[] = [];
        let page = 1;
        let totalPages = 1;

        do {
            const currentPage = page;
            const response = await withRetry(async () => {
                const result = await wooGet("products", {
                    per_page: 100,
                    page: currentPage,
                    status: "publish",
                });
                return {
                    list: expectList<WooProduct>(result.data, "liste des produits"),
                    totalPages: parseInt(result.headers?.["x-wp-totalpages"] || "1", 10),
                };
            }, wooRetryOptions());

            products.push(...response.list.map(ensureSlug));
            totalPages = response.totalPages;
            page++;
        } while (page <= totalPages && page <= 10);

        // Une boutique sans aucun produit publié n'existe pas : réponse tronquée.
        if (products.length === 0) {
            throw new WooUnavailableError("WooCommerce a renvoyé un catalogue vide");
        }

        setCache("catalogue", products);
        return products;
    });
}

const cachedCatalogue = unstable_cache(loadCatalogue, ["woo-catalogue-v1"], { revalidate: 300 });

/**
 * Tous les produits publiés, du plus récent au plus ancien.
 * Lève WooUnavailableError si WooCommerce est en panne et qu'aucun catalogue
 * n'est en cache : jamais de liste vide à la place.
 */
export const fetchWooProducts = (): Promise<WooProduct[]> =>
    cachedCatalogue()
        .catch(logAndRethrow("Error fetching WooCommerce products:"))
        .catch(fallbackOutsideProduction<WooProduct[]>([]));

/**
 * Demande directe d'un produit par slug (5 min de cache), pour un produit absent
 * du catalogue en cache. Une panne lève une erreur et n'est pas mise en cache ;
 * un slug inconnu de WooCommerce est une réponse valide (`null`), mise en cache.
 */
const cachedProductBySlug = (slug: string) => unstable_cache(
    async (s: string): Promise<WooProduct | null> => {
        const list = await withRetry(async () => {
            const response = await wooGet("products", {
                slug: s,
                status: "publish",
            });
            return expectList<WooProduct>(response.data, `produit "${s}"`);
        }, wooRetryOptions());

        return list.length > 0 ? ensureSlug(list[0]) : null;
    },
    [`woo-product-by-slug-${slug}`],
    { revalidate: 300 }
)(slug);

/**
 * Produit par slug : `null` s'il n'existe pas, WooUnavailableError si
 * WooCommerce est en panne et que le produit n'est pas dans le catalogue en cache.
 */
export const fetchWooProductBySlug = (slug: string): Promise<WooProduct | null> =>
    productFromCatalogueOrApi(
        slug,
        fetchWooProducts,
        () => cachedProductBySlug(slug).catch(logAndRethrow(`Error fetching product with slug "${slug}":`)),
    );

/**
 * Produits d'une catégorie, tirés du catalogue : aucun appel de plus.
 */
export async function fetchWooProductsByCategory(categorySlug: string): Promise<WooProduct[]> {
    const [products, categories] = await Promise.all([
        fetchWooProducts(),
        // L'arborescence ne sert qu'à inclure les sous-catégories : on s'en passe si elle manque.
        allCategories().catch(() => [] as WooCategory[]),
    ]);
    return productsInCategory(products, categorySlug, categories);
}

/**
 * Produits mis en avant sur l'accueil, tirés du catalogue.
 */
export async function getFeaturedWooProducts(): Promise<WooProduct[]> {
    return featuredProducts(await fetchWooProducts());
}

/**
 * Produits en promotion, tirés du catalogue.
 */
export async function getPromoWooProducts(): Promise<WooProduct[]> {
    return promoProducts(await fetchWooProducts());
}

/**
 * Search products by query string (not cached — live results)
 */
export async function searchWooProducts(query: string): Promise<WooProduct[]> {
    if (!query || !query.trim()) return [];

    try {
        const response = await client.get("products", {
            search: query,
            per_page: 20,
            status: "publish",
        });
        return (response.data as WooProduct[]).map(ensureSlug);
    } catch (error) {
        console.error(`Error searching products for "${query}":`, error);
        return [];
    }
}
/**
 * Toutes les catégories WooCommerce, chargées une seule fois et gardées 10 minutes.
 * Une panne lève une erreur et n'est pas mise en cache.
 */
const cachedAllCategories = unstable_cache(
    async (): Promise<WooCategory[]> => {
        const list = await singleFlight("categories", () =>
            withRetry(async () => {
                const response = await wooGet("products/categories", {
                    per_page: 100,
                    hide_empty: false,
                });
                return expectList<WooCategory>(response.data, "catégories");
            }, wooRetryOptions()),
        );

        // WooCommerce a toujours au moins la catégorie par défaut : liste vide = réponse tronquée.
        if (list.length === 0) {
            throw new WooUnavailableError("WooCommerce n'a renvoyé aucune catégorie");
        }

        return list.map((cat) => ({ ...cat, name: decodeHtmlEntities(cat.name) }));
    },
    ["woo-categories-v3"],
    { revalidate: 600 }
);

const allCategories = (): Promise<WooCategory[]> =>
    cachedAllCategories()
        .catch(logAndRethrow("Error fetching WooCommerce categories:"))
        .catch(fallbackOutsideProduction<WooCategory[]>([]));

/**
 * Catégories de la boutique (sans « Non classé »), avec leurs images.
 */
export async function fetchWooCategories(): Promise<WooCategory[]> {
    return (await allCategories()).filter(
        (cat) => cat.slug !== "non-classe" && cat.slug !== "uncategorized",
    );
}

/**
 * Une catégorie par slug, tirée de la liste en cache : `null` si elle n'existe pas.
 */
export async function fetchWooCategoryBySlug(slug: string): Promise<WooCategory | null> {
    return (await allCategories()).find((cat) => cat.slug === slug) ?? null;
}

export default client;
