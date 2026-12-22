import { unstable_cache } from "next/cache";
import { fetchWooProducts, wooGetList } from "./woocommerce";
import { WooBrand } from "./woocommerce-types";
import {
    WooUnavailableError,
    fallbackOutsideProduction,
    isRouteMissing,
    withRetry,
    wooRetryOptions,
} from "./woo-resilience";

/**
 * Marques de la boutique : taxonomie WooCommerce, sinon attribut « Marque » des
 * produits.
 *
 * Une panne lève une erreur et n'est pas mise en cache : la dernière bonne liste
 * reste servie. Avant SAV-2026-020, une panne passagère donnait une liste vide
 * ou les quatre marques par défaut, gardées 5 minutes.
 */
const cachedBrands = unstable_cache(
    async (): Promise<WooBrand[]> => {
        // `null` : WordPress répond que la route des marques n'existe pas (extension
        // absente), on lit alors les attributs des produits. Toute autre erreur est
        // une panne, y compris un 404 qui ne vient pas de WordPress.
        const taxonomy = await withRetry(async () => {
            try {
                const response = await wooGetList<Record<string, unknown>>(
                    "marques",
                    "products/brands",
                    { hide_empty: false, per_page: 50 },
                    { what: "marques" },
                );
                return response.list;
            } catch (error) {
                if (isRouteMissing(error)) return null;
                throw error;
            }
        }, wooRetryOptions());

        if (taxonomy && taxonomy.length > 0) {
            return taxonomy
                .map((b) => ({
                    id: b.id as number,
                    name: b.name as string,
                    slug: b.slug as string,
                    description: b.description as string | undefined,
                    count: b.count as number | undefined,
                    // Pluck image from the standard meta structure for brands taxonomy
                    image: b.image ? (typeof b.image === "string" ? b.image : (b.image as Record<string, string>).src) : null,
                }))
                .sort((a, b) => a.name.localeCompare(b.name));
        }

        // Fallback 1: Extract from local product attributes named "Marque"
        const products = await fetchWooProducts();

        // Des produits rattachés à une marque alors que WooCommerce ne renvoie aucune
        // marque : la réponse est tronquée. C'est une panne, pas « aucune marque » :
        // sinon cinq pages marques sur six deviendraient introuvables.
        if (products.some((product) => (product.brands?.length ?? 0) > 0)) {
            throw new WooUnavailableError("WooCommerce n'a renvoyé aucune marque alors que des produits en portent");
        }
        const brandSet = new Set<string>();
        const brands: WooBrand[] = [];

        products.forEach((product) => {
            if (!product.attributes) return;

            const brandAttr = product.attributes.find(
                (attr) => attr.name.toLowerCase() === "marque" || attr.name.toLowerCase() === "marques",
            );

            if (brandAttr && brandAttr.options && brandAttr.options.length > 0) {
                brandAttr.options.forEach((option) => {
                    const trimmedName = option.trim();
                    if (trimmedName && !brandSet.has(trimmedName)) {
                        brandSet.add(trimmedName);
                        const slug = trimmedName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
                        brands.push({ id: brands.length + 1, name: trimmedName, slug: slug, image: null });
                    }
                });
            }
        });

        if (brands.length > 0) {
            return brands.sort((a, b) => a.name.localeCompare(b.name));
        }

        // Fallback 2: Visual defaults so the carousel isn't blank during launch
        return [
            { id: 1, name: "Ayur-vana", slug: "ayur-vana" },
            { id: 2, name: "Graine Sauvage", slug: "graine-sauvage" },
            { id: 3, name: "Terra Etica", slug: "terra-etica" },
            { id: 4, name: "Najel", slug: "najel" },
        ];
    },
    ["woo-brands-taxonomy-v4"],
    { revalidate: 300 } // Cache for 5 minutes instead of 1 hour to see new brands quickly
);

/**
 * Fetch all unique brands from products attributes or product_brand taxonomy
 */
export const fetchWooBrands = (): Promise<WooBrand[]> =>
    cachedBrands()
        .catch((error: unknown): never => {
            console.error("Error extracting WooCommerce brands:", error);
            throw error;
        })
        .catch(fallbackOutsideProduction<WooBrand[]>([]));
