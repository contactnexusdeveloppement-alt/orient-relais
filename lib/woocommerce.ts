import WooCommerceRestApi from "@woocommerce/woocommerce-rest-api";
import { WooProduct, WooCategory } from "@/lib/woocommerce-types";
import { unstable_cache } from "next/cache";
import { productBySlugOrFallback, withRetry } from "@/lib/woo-resilience";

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

// ─── Category ID cache ────────────────────────────────────────────
// WooCommerce category IDs don't change often, cache them aggressively.
const categoryIdCache = new Map<string, number>();

async function getCategoryId(slug: string): Promise<number | null> {
    if (categoryIdCache.has(slug)) return categoryIdCache.get(slug)!;

    try {
        const response = await client.get("products/categories", {
            slug,
            per_page: 10,
        });
        if (response.data.length > 0) {
            const id = response.data[0].id;
            categoryIdCache.set(slug, id);
            return id;
        }
    } catch (error) {
        console.error(`Error fetching category ID for "${slug}":`, error);
    }
    return null;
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
 * Fetch all products from WooCommerce.
 * Cached with Next.js ISR (revalidates every 60 seconds).
 */
export const fetchWooProducts = (page = 1, perPage = 100) => unstable_cache(
    async (p: number, pp: number): Promise<WooProduct[]> => {
        const cacheKey = `all-products-${p}-${pp}`;
        const cached = getCached<WooProduct[]>(cacheKey);
        if (cached) return cached;

        try {
            const allProducts: WooProduct[] = [];
            let currentPage = p;
            let hasMore = true;

            while (hasMore) {
                const response = await client.get("products", {
                    per_page: Math.min(pp, 100),
                    page: currentPage,
                    status: "publish",
                });

                const products = (response.data as WooProduct[]).map(ensureSlug);
                allProducts.push(...products);

                const totalPages = parseInt(response.headers?.["x-wp-totalpages"] || "1", 10);
                hasMore = currentPage < totalPages;
                currentPage++;

                if (currentPage > 10) break;
            }

            setCache(cacheKey, allProducts);
            return allProducts;
        } catch (error) {
            console.error("Error fetching WooCommerce products:", error);
            return [];
        }
    },
    [`woo-all-products-${page}-${perPage}`],
    { revalidate: 300 }
)(page, perPage);

/**
 * Fetch a single product by slug (cached 5 min).
 *
 * Un échec de l'API n'est jamais mis en cache : la fonction mise en cache lève
 * l'erreur (après un nouvel essai), et unstable_cache renvoie alors la dernière
 * bonne valeur s'il en a une. Avant ce correctif, un échec renvoyait `null`,
 * gardé 5 minutes : la fiche affichait « introuvable » en noindex alors que le
 * produit existait (SAV-2026-020).
 */
const cachedProductBySlug = (slug: string) => unstable_cache(
    async (s: string): Promise<WooProduct | null> => {
        const response = await withRetry(() =>
            client.get("products", {
                slug: s,
                status: "publish",
            }),
        );

        if (!Array.isArray(response.data)) {
            throw new Error(`Réponse inattendue de WooCommerce pour le produit "${s}"`);
        }

        // Slug inconnu de WooCommerce : réponse valide, mise en cache.
        return response.data.length > 0 ? ensureSlug(response.data[0]) : null;
    },
    [`woo-product-by-slug-${slug}`],
    { revalidate: 300 }
)(slug);

/**
 * Produit par slug : `null` s'il n'existe pas, WooUnavailableError si l'API est
 * en panne et que le produit n'est pas non plus dans la liste en cache.
 */
export const fetchWooProductBySlug = (slug: string): Promise<WooProduct | null> =>
    productBySlugOrFallback(
        slug,
        () =>
            cachedProductBySlug(slug).catch((error) => {
                console.error(`Error fetching product with slug "${slug}":`, error);
                throw error;
            }),
        // Repli : la liste complète, déjà en cache pour le sitemap et la boutique.
        () => fetchWooProducts(1, 100),
    );

/**
 * Fetch products by category slug (cached 60s)
 */
export const fetchWooProductsByCategory = (categorySlug: string) => unstable_cache(
    async (slug: string): Promise<WooProduct[]> => {
        const cacheKey = `category-${slug}`;
        const cached = getCached<WooProduct[]>(cacheKey);
        if (cached) return cached;

        try {
            const removeAccents = (str: string) => str.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
            const normalizedSlug = removeAccents(slug.toLowerCase());

            // Handle aliases (old slugs → new WooCommerce slugs)
            let searchSlug = normalizedSlug;
            if (normalizedSlug === "savons") searchSlug = "savons-dalep";
            if (normalizedSlug === "huiles") searchSlug = "huiles-essentielles";
            if (normalizedSlug === "complements-alimentaires") searchSlug = "complements";
            if (normalizedSlug === "soins") searchSlug = "soins-et-beaute";

            // Get category ID (cached permanently in memory)
            const categoryId = await getCategoryId(searchSlug);

            if (categoryId) {
                const response = await client.get("products", {
                    category: categoryId.toString(),
                    per_page: 100,
                    status: "publish",
                });
                const products = (response.data as WooProduct[]).map(ensureSlug);
                setCache(cacheKey, products);
                return products;
            }

            // Fallback: fetch all products and filter client-side
            const allProducts = await fetchWooProducts(1, 100);
            const filtered = allProducts.filter(p =>
                p.categories.some(c => {
                    const catSlugNorm = removeAccents(c.slug || "");
                    const catNameNorm = removeAccents(c.name.toLowerCase()).replace(/ /g, "-");
                    return catSlugNorm === searchSlug || catNameNorm === searchSlug;
                })
            );
            setCache(cacheKey, filtered);
            return filtered;
        } catch (error) {
            console.error(`Error fetching products for category "${slug}":`, error);
            return [];
        }
    },
    [`woo-products-by-category-${categorySlug}`],
    { revalidate: 300 }
)(categorySlug);

/**
 * Get featured products (cached 60s)
 */
export const getFeaturedWooProducts = unstable_cache(
    async (): Promise<WooProduct[]> => {
        try {
            const response = await client.get("products", {
                featured: true,
                per_page: 20,
                status: "publish",
            });
            const products = (response.data as WooProduct[]).map(ensureSlug);

            if (products.length === 0) {
                const fallback = await client.get("products", {
                    per_page: 8,
                    status: "publish",
                    orderby: "date",
                    order: "desc",
                });
                return (fallback.data as WooProduct[]).map(ensureSlug);
            }

            return products;
        } catch (error) {
            console.error("Error fetching featured products:", error);
            return [];
        }
    },
    ["woo-featured-products"],
    { revalidate: 120 }
);

/**
 * Get promotional products (cached 60s)
 */
export const getPromoWooProducts = unstable_cache(
    async (): Promise<WooProduct[]> => {
        try {
            const response = await client.get("products", {
                on_sale: true,
                per_page: 20,
                status: "publish",
            });
            return (response.data as WooProduct[]).map(ensureSlug);
        } catch (error) {
            console.error("Error fetching promo products:", error);
            return [];
        }
    },
    ["woo-promo-products"],
    { revalidate: 120 }
);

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
 * Fetch all WooCommerce categories with images (cached 60s)
 */
export const fetchWooCategories = unstable_cache(
    async (): Promise<WooCategory[]> => {
        try {
            const response = await client.get("products/categories", {
                per_page: 100,
                hide_empty: false,
            });
            const cats = (response.data as WooCategory[])
                .filter((cat) => cat.slug !== "non-classe" && cat.slug !== "uncategorized")
                .map((cat) => ({ ...cat, name: decodeHtmlEntities(cat.name) }));
            return cats;
        } catch (error) {
            console.error("Error fetching WooCommerce categories:", error);
            return [];
        }
    },
    ["woo-categories-v2"],
    { revalidate: 600 }
);

/**
 * Fetch a single WooCommerce category by slug (cached 60s)
 */
export const fetchWooCategoryBySlug = (slug: string) => unstable_cache(
    async (s: string): Promise<WooCategory | null> => {
        try {
            const response = await client.get("products/categories", {
                slug: s,
                per_page: 1,
            });
            if (response.data.length > 0) {
                const cat = response.data[0] as WooCategory;
                return { ...cat, name: decodeHtmlEntities(cat.name) };
            }
            return null;
        } catch (error) {
            console.error(`Error fetching category "${s}":`, error);
            return null;
        }
    },
    [`woo-category-by-slug-${slug}`],
    { revalidate: 600 }
)(slug);

export default client;
