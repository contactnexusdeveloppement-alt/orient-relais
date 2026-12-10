/**
 * Système de campagnes promo — source unique de vérité.
 *
 * Toutes les dates sont au format YYYY-MM-DD dans le fuseau Europe/Paris,
 * bornes INCLUSIVES. La comparaison se fait lexicographiquement sur ce
 * format trié (pas d'arithmétique de Date, donc pas de piège DST).
 *
 * Ce module est volontairement SANS "use client" et ne doit être importé
 * que par des composants serveur (PromoBanner, ReapproNotice). Les
 * composants client reçoivent des primitives en props, jamais ce module —
 * la logique de date reste donc hors du bundle client.
 */

import { todayInParis } from "./paris-date";

export { todayInParis };

export type Campaign = {
    id: string;
    startDate: string; // YYYY-MM-DD Paris, inclusif
    endDate: string; // YYYY-MM-DD Paris, inclusif ("9999-12-31" = permanent)
    priority: number; // plus haut = gagne si plusieurs actives
    emoji: string;
    title: string;
    body: string;
    // strong = bg plus marqué, texte plus gros ; festive = annonce d'événement
    // (fond vert sapin, accents dorés)
    variant: "soft" | "strong" | "festive";
    /** Ligne mise en avant entre le titre et le texte (dates d'un événement…). */
    highlight?: string;
    /** Lien d'action affiché dans la bannière. */
    cta?: { label: string; href: string };
    /** Bloc d'annonce affiché sur la page d'accueil (EventSpotlight). */
    spotlight?: {
        eyebrow: string;
        heading: string;
        days: { weekday: string; day: string; month: string }[];
        text: string;
        /** Liste courte affichée en pastilles sous le texte (produits, thèmes…). */
        items?: string[];
        links: { label: string; href: string }[];
        footnote?: string;
    };
};

export const CAMPAIGNS: Campaign[] = [
    {
        id: "cadeau-5-39",
        startDate: "2026-05-28",
        endDate: "9999-12-31",
        priority: 1,
        emoji: "🎁",
        title: "Cadeau surprise offert",
        body: "Un cadeau de 5 € pour toute commande à partir de 39 € d'achat.",
        variant: "soft",
    },
    {
        id: "reappro-2026",
        startDate: "2026-06-18",
        endDate: "2026-07-18",
        priority: 10,
        emoji: "🏖️",
        title: "Réapprovisionnement en cours",
        body: "Du 18 juin au 18 juillet. Les commandes restent ouvertes, livraison à partir du 20 juillet 2026.",
        variant: "strong",
    },
    {
        // Demande du client (mail du 08/12/2026). Il n'a donné ni horaires, ni
        // lieu, ni numéro de stand : ne pas en ajouter sans sa confirmation.
        // Retrait automatique après le dimanche 13/12 (borne inclusive).
        id: "marche-noel-maurepas-2026",
        startDate: "2026-12-10",
        endDate: "2026-12-13",
        priority: 20,
        emoji: "🎄",
        title: "Marché de Noël de Maurepas",
        highlight: "Vendredi 11, samedi 12 et dimanche 13 décembre 2026",
        body: "Venez découvrir nos coffrets cadeaux, nos miels et nos cosmétiques bio pour les fêtes de fin d'année.",
        variant: "festive",
        cta: { label: "Voir les coffrets cadeaux", href: "/categorie/coffrets" },
        spotlight: {
            eyebrow: "Du 11 au 13 décembre 2026",
            heading: "Retrouvez-nous au marché de Noël de Maurepas",
            days: [
                { weekday: "Vendredi", day: "11", month: "décembre" },
                { weekday: "Samedi", day: "12", month: "décembre" },
                { weekday: "Dimanche", day: "13", month: "décembre" },
            ],
            text: "Venez nous y rencontrer et découvrir nos idées cadeaux pour les fêtes de fin d'année :",
            // Liste donnée par le client (10/12). « bio » seulement là où une
            // gamme certifiée existe au catalogue (Cosmos Organic, huiles
            // essentielles Terra Etica bio). Miels, bonbons, savons et huiles
            // végétales : sans « bio » tant que le client n'a pas fourni de
            // certificat. « Les Ruchers de l'Espoir » : nom non vérifié, à
            // ajouter quand le client l'aura confirmé par écrit.
            items: [
                "Miels",
                "Bonbons au miel",
                "Bougies en cire d'abeille",
                "Cosmétiques bio",
                "Savons d'Alep",
                "Huiles végétales",
                "Huiles essentielles bio",
                "Coffrets cadeaux et parfums",
                "Idées cadeaux",
                "Sacs artisanaux",
                "Vases en céramique",
                "Supports de téléphone",
            ],
            links: [
                { label: "Voir les coffrets cadeaux", href: "/categorie/coffrets" },
                { label: "Voir les miels", href: "/categorie/miel" },
            ],
            footnote: "Vous ne pouvez pas venir ? Une partie de ces produits est aussi en vente sur le site.",
        },
    },
];

/** ID de la campagne de réapprovisionnement — utilisé par ReapproNotice. */
export const REAPPRO_CAMPAIGN_ID = "reappro-2026";

/** Une campagne est-elle active à la date donnée (bornes inclusives) ? */
export function isActiveOn(campaign: Campaign, today: string): boolean {
    return today >= campaign.startDate && today <= campaign.endDate;
}

/**
 * Sélectionne la campagne active aujourd'hui ayant la priorité la plus
 * haute. Renvoie null si aucune n'est active.
 */
export function getActiveCampaign(today: string = todayInParis()): Campaign | null {
    const active = CAMPAIGNS.filter((c) => isActiveOn(c, today));
    if (active.length === 0) return null;
    return active.reduce((best, c) => (c.priority > best.priority ? c : best));
}

/**
 * Renvoie la campagne de réapprovisionnement si elle est active aujourd'hui,
 * sinon null. Utilisé par l'avertissement panier / checkout pour garder la
 * fenêtre de dates au même endroit que le reste des campagnes.
 */
export function getActiveReapproCampaign(today: string = todayInParis()): Campaign | null {
    const c = CAMPAIGNS.find((x) => x.id === REAPPRO_CAMPAIGN_ID);
    if (!c) return null;
    return isActiveOn(c, today) ? c : null;
}
