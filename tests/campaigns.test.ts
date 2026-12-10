import { describe, expect, it } from "vitest";
import { getActiveCampaign } from "@/components/promo/campaigns";

const MARKET = "marche-noel-maurepas-2026";
const PERMANENT = "cadeau-5-39";

describe("campagne marché de Noël de Maurepas 2026", () => {
    it.each(["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"])(
        "est affichée le %s, devant le bandeau permanent",
        (day) => {
            expect(getActiveCampaign(day)?.id).toBe(MARKET);
        },
    );

    it("n'est pas affichée avant le 10 décembre", () => {
        expect(getActiveCampaign("2026-12-09")?.id).toBe(PERMANENT);
    });

    it("se retire toute seule après le dimanche 13 décembre", () => {
        expect(getActiveCampaign("2026-12-14")?.id).toBe(PERMANENT);
        expect(getActiveCampaign("2027-12-11")?.id).toBe(PERMANENT);
    });

    it("porte les trois jours du marché dans le bloc d'accueil", () => {
        const days = getActiveCampaign("2026-12-11")?.spotlight?.days.map((d) => `${d.weekday} ${d.day}`);
        expect(days).toEqual(["Vendredi 11", "Samedi 12", "Dimanche 13"]);
    });
});

describe("liste de produits du marché de Noël", () => {
    const items = getActiveCampaign("2026-12-11")?.spotlight?.items ?? [];

    it("reste courte pour tenir sur un téléphone", () => {
        expect(items.length).toBeGreaterThan(0);
        expect(items.length).toBeLessThanOrEqual(12);
    });

    it("ne dit « bio » que pour les gammes certifiées au catalogue", () => {
        const bio = items.filter((i) => /\bbio\b/i.test(i));
        expect(bio).toEqual(["Cosmétiques bio", "Huiles essentielles bio"]);
    });
});
