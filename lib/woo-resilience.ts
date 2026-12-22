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

/** Appel refusé sans partir : WooCommerce vient d'échouer, on n'insiste pas tout de suite. */
export class WooPausedError extends WooUnavailableError {
    constructor(message: string) {
        super(message);
        this.name = "WooPausedError";
    }
}

/** Vrai pendant `next build`. */
export function isProductionBuild(): boolean {
    return process.env.NEXT_PHASE === "phase-production-build";
}

/** Sur Vercel (build ou service). Plusieurs indices : on ne dépend pas d'une seule variable. */
function isOnVercel(): boolean {
    return Boolean(
        process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL || process.env.NOW_BUILDER,
    );
}

/**
 * Build d'essai sur un poste de travail (clés factices, pas de WooCommerce) :
 * il faut le demander avec `WOO_ALLOW_EMPTY_BUILD=1`. Sans cette variable, tout
 * build échoue si WooCommerce ne répond pas. Elle est ignorée sur Vercel : un
 * déploiement ne publie jamais une boutique vide.
 */
export function isScratchBuild(): boolean {
    return isProductionBuild() && process.env.WOO_ALLOW_EMPTY_BUILD === "1" && !isOnVercel();
}

/** Build destiné à être mis en ligne : tout build qui n'est pas un build d'essai. */
export function isDeployBuild(): boolean {
    return isProductionBuild() && !isScratchBuild();
}

/**
 * Nombre d'essais par appel.
 * - build à mettre en ligne : on patiente, un appel en échec fait échouer le build ;
 * - build d'essai et `next dev` : un seul essai, l'échec donne une liste vide ;
 * - en production : un nouvel essai rapide.
 */
export function wooRetryOptions(): { retries: number; delayMs: number } {
    if (isDeployBuild()) return { retries: 3, delayMs: 2000 };
    if (!mustSurfaceOutage()) return { retries: 0, delayMs: 0 };
    return { retries: 1, delayMs: 300 };
}

/** Les clés de l'API sont refusées (401) : réessayer ne changera rien. */
export function areKeysRefused(error: unknown): boolean {
    return (error as { response?: { status?: number } } | null)?.response?.status === 401;
}

/**
 * Relance `fn` après un court délai si elle échoue. Pas de relance quand elle ne
 * peut rien changer : clés refusées, ou appels suspendus après une panne.
 */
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
            if (error instanceof WooPausedError || areKeysRefused(error)) break;
            if (attempt < retries) {
                await new Promise((resolve) => setTimeout(resolve, delayMs));
            }
        }
    }
    throw lastError;
}

/**
 * Après un échec, faut-il cesser d'appeler WooCommerce un moment ?
 *
 * L'hébergement mutualisé tombe sous la charge : insister pendant une panne la
 * prolonge. Dès qu'un appel a épuisé ses essais, les suivants de même nature
 * lèvent tout de suite une erreur de panne (la dernière bonne réponse reste
 * servie) : 20 secondes en service, une minute pendant un build ou `next dev`.
 * `allEndpoints` : la pause vaut pour toute l'API (clés refusées, ou travail
 * sans WooCommerce).
 */
export function pauseAfterFailure(
    consecutiveFailures: number,
    error?: unknown,
): { ms: number; allEndpoints: boolean } {
    const keysRefused = areKeysRefused(error);
    const withoutWoo = !mustSurfaceOutage();
    if (!keysRefused && consecutiveFailures <= wooRetryOptions().retries) {
        return { ms: 0, allEndpoints: false };
    }
    const inService = !withoutWoo && !isProductionBuild();
    return { ms: inService ? 20_000 : 60_000, allEndpoints: withoutWoo || keysRefused };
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

/**
 * WordPress répond lui-même que la route n'existe pas (extension absente) : ce
 * n'est pas une panne. Un 404 sans ce code vient de l'hébergement : c'en est une.
 */
export function isRouteMissing(error: unknown): boolean {
    const response = (error as { response?: { status?: number; data?: { code?: string } } } | null)?.response;
    return response?.status === 404 && response.data?.code === "rest_no_route";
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
 * Une panne de WooCommerce doit-elle remonter en erreur ? Oui, sauf demande contraire.
 * - en production : Next garde alors la dernière bonne version de la page ;
 * - pendant un build : il échoue, et la production reste sur la version en ligne
 *   au lieu de publier une boutique vide ;
 * - exceptions : `next dev` et le build d'essai (`WOO_ALLOW_EMPTY_BUILD=1`), pour
 *   compiler et travailler avec des clés factices (les listes sont alors vides).
 */
export function mustSurfaceOutage(): boolean {
    if (process.env.NODE_ENV === "development") return false;
    return !isScratchBuild();
}

let scratchBuildHintShown = false;

/** Pour un `.catch()` : relance l'erreur là où une panne doit remonter, sinon renvoie la valeur de repli. */
export function fallbackOutsideProduction<T>(fallback: T): (error: unknown) => T {
    return (error) => {
        if (mustSurfaceOutage()) {
            if (isProductionBuild() && !isOnVercel() && !scratchBuildHintShown) {
                scratchBuildHintShown = true;
                console.error(
                    "[woocommerce] WooCommerce ne répond pas : le build s'arrête. " +
                        "Pour un build d'essai sans WooCommerce (listes vides) : WOO_ALLOW_EMPTY_BUILD=1 npm run build",
                );
            }
            throw error;
        }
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
