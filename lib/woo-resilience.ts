/**
 * Résilience face à l'API WooCommerce (hébergement mutualisé : réponses parfois
 * lentes ou en erreur). Fonctions pures, sans dépendance à Next, pour pouvoir
 * être testées.
 *
 * Règle commune (SAV-2026-020) : une panne n'est jamais confondue avec « rien à
 * afficher ». Elle lève une erreur, donc elle n'est jamais mise en cache, et la
 * dernière bonne réponse reste servie.
 */

/** L'API n'a pas répondu correctement : à ne pas confondre avec « introuvable ». */
export class WooUnavailableError extends Error {
    constructor(message: string, options?: { cause?: unknown }) {
        super(message, options);
        this.name = "WooUnavailableError";
    }
}

/** Vrai pendant `next build`. */
export function isProductionBuild(): boolean {
    return process.env.NEXT_PHASE === "phase-production-build";
}

/** Vrai pendant un build lancé par Vercel (production ou preview). */
export function isVercelBuild(): boolean {
    return isProductionBuild() && process.env.VERCEL === "1";
}

/**
 * Nombre d'essais par appel.
 * - build Vercel : on patiente, un appel en échec fait échouer le déploiement ;
 * - build local et `next dev` : un seul essai, l'échec donne une liste vide ;
 * - en production : un nouvel essai rapide.
 */
export function wooRetryOptions(): { retries: number; delayMs: number } {
    if (isVercelBuild()) return { retries: 3, delayMs: 2000 };
    if (!mustSurfaceOutage()) return { retries: 0, delayMs: 0 };
    return { retries: 1, delayMs: 300 };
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
 * WooCommerce répond parfois 200 avec autre chose qu'une liste (page d'erreur
 * de l'hébergeur, objet d'erreur) : c'est une panne, pas une liste vide.
 */
export function expectList<T>(data: unknown, what: string): T[] {
    if (!Array.isArray(data)) {
        throw new WooUnavailableError(`Réponse inattendue de WooCommerce (${what})`);
    }
    return data as T[];
}

/** L'API répond 404 : la route n'existe pas (extension absente), ce n'est pas une panne. */
export function isNotFoundResponse(error: unknown): boolean {
    return (error as { response?: { status?: number } } | null)?.response?.status === 404;
}

/**
 * Regroupe les appels simultanés de même clé : un seul appel part vers
 * WooCommerce, tous les demandeurs reçoivent sa réponse.
 */
export function createSingleFlight() {
    const running = new Map<string, Promise<unknown>>();
    return function singleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
        const current = running.get(key) as Promise<T> | undefined;
        if (current) return current;
        const promise = fn().finally(() => running.delete(key));
        running.set(key, promise);
        return promise;
    };
}

/**
 * Une panne de WooCommerce doit-elle remonter en erreur ?
 * - en production : oui, Next garde alors la dernière bonne version de la page ;
 * - build Vercel : oui, le déploiement échoue et la production reste sur la
 *   version en ligne au lieu de publier une boutique vide ;
 * - build ailleurs et `next dev` : non, pour pouvoir compiler et travailler avec
 *   des clés factices (les listes sont alors vides).
 */
export function mustSurfaceOutage(): boolean {
    if (process.env.NODE_ENV === "development") return false;
    if (isProductionBuild()) return isVercelBuild();
    return true;
}

/** Pour un `.catch()` : relance l'erreur là où une panne doit remonter, sinon renvoie la valeur de repli. */
export function fallbackOutsideProduction<T>(fallback: T): (error: unknown) => T {
    return (error) => {
        if (mustSurfaceOutage()) throw error;
        return fallback;
    };
}

/**
 * Renvoie le produit, ou `null` si WooCommerce confirme qu'il n'existe pas.
 *
 * On cherche d'abord dans le catalogue en cache (aucun appel de plus). S'il n'y
 * est pas (produit tout juste publié, adresse inconnue) ou si le catalogue est
 * indisponible, on interroge WooCommerce pour ce produit. Si cet appel échoue
 * aussi, on lève WooUnavailableError : l'appelant sait que ce n'est pas un vrai
 * « introuvable ».
 */
export async function productFromCatalogueOrApi<T extends { slug: string }>(
    slug: string,
    catalogue: () => Promise<T[]>,
    bySlug: () => Promise<T | null>,
): Promise<T | null> {
    try {
        const fromCatalogue = (await catalogue()).find((product) => product.slug === slug);
        if (fromCatalogue) return fromCatalogue;
    } catch {
        // Catalogue indisponible : on tente la demande directe ci-dessous.
    }

    try {
        return await bySlug();
    } catch (error) {
        throw new WooUnavailableError(`WooCommerce indisponible pour le produit "${slug}"`, { cause: error });
    }
}
