/**
 * Date du jour au format YYYY-MM-DD dans le fuseau Europe/Paris.
 *
 * Module séparé de campaigns.ts pour pouvoir être importé côté client
 * (ExpiresAfter) sans embarquer la liste des campagnes dans le bundle.
 */
export function todayInParis(): string {
    // "en-CA" produit toujours YYYY-MM-DD, donc triable lexicographiquement.
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Paris",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(new Date());
}
