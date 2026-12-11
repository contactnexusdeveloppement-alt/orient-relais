/**
 * Résilience face à l'API WooCommerce (hébergement mutualisé : réponses parfois
 * lentes ou en erreur). Fonctions pures, sans dépendance à Next, pour pouvoir
 * être testées.
 */

/** L'API n'a pas répondu correctement : à ne pas confondre avec « introuvable ». */
export class WooUnavailableError extends Error {
    constructor(message: string, options?: { cause?: unknown }) {
        super(message, options);
        this.name = "WooUnavailableError";
    }
}

/** Relance `fn` après un court délai si elle échoue. */
export async function withRetry<T>(
    fn: () => Promise<T>,
    { retries = 1, delayMs = 300 }: { retries?: number; delayMs?: number } = {},
): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            return await fn();
        } catch (error) {
            lastError = error;
            if (attempt < retries) {
                await new Promise((resolve) => setTimeout(resolve, delayMs));
            }
        }
    }
    throw lastError;
}

/**
 * Renvoie le produit, ou `null` si WooCommerce confirme qu'il n'existe pas.
 *
 * Si `bySlug` échoue (API en panne), on cherche le produit dans la liste de
 * repli. S'il n'y est pas non plus, on lève WooUnavailableError : l'appelant
 * sait alors que ce n'est pas un vrai « introuvable ».
 */
export async function productBySlugOrFallback<T extends { slug: string }>(
    slug: string,
    bySlug: () => Promise<T | null>,
    allProducts: () => Promise<T[]>,
): Promise<T | null> {
    try {
        return await bySlug();
    } catch (error) {
        const list = await allProducts().catch(() => [] as T[]);
        const fromList = list.find((product) => product.slug === slug);
        if (fromList) return fromList;
        throw new WooUnavailableError(`WooCommerce indisponible pour le produit "${slug}"`, { cause: error });
    }
}
