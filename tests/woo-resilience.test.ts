import { afterEach, describe, expect, it, vi } from "vitest";
import {
    WooUnavailableError,
    createSingleFlight,
    expectList,
    fallbackOutsideProduction,
    isRouteMissing,
    pauseAfterFailure,
    isDeployBuild,
    isScratchBuild,
    mustSurfaceOutage,
    productFromCatalogueOrApi,
    WooPausedError,
    areKeysRefused,
    withRetry,
    wooRetryOptions,
} from "@/lib/woo-resilience";
import { featuredProducts, productsInCategory, promoProducts, resolveCategorySlug } from "@/lib/woo-catalogue";
import type { WooProduct } from "@/lib/woocommerce-types";

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("withRetry", () => {
    it("renvoie le résultat sans relance quand le premier essai réussit", async () => {
        const fn = vi.fn().mockResolvedValue("ok");
        await expect(withRetry(fn, { delayMs: 1 })).resolves.toBe("ok");
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it("relance une fois après un échec", async () => {
        const fn = vi.fn().mockRejectedValueOnce(new Error("coupure")).mockResolvedValue("ok");
        await expect(withRetry(fn, { delayMs: 1 })).resolves.toBe("ok");
        expect(fn).toHaveBeenCalledTimes(2);
    });

    it("propage l'erreur après le dernier essai", async () => {
        const fn = vi.fn().mockRejectedValue(new Error("coupure"));
        await expect(withRetry(fn, { delayMs: 1 })).rejects.toThrow("coupure");
        expect(fn).toHaveBeenCalledTimes(2);
    });
});

describe("expectList", () => {
    it("accepte une liste, même vide", () => {
        expect(expectList([1, 2], "test")).toEqual([1, 2]);
        expect(expectList([], "test")).toEqual([]);
    });

    it("traite toute autre réponse comme une panne", () => {
        for (const body of [{ code: "internal_error" }, "<html>503</html>", null, undefined]) {
            expect(() => expectList(body, "test")).toThrow(WooUnavailableError);
        }
    });
});

describe("isRouteMissing", () => {
    it("ne reconnaît que le 404 de WordPress « route absente »", () => {
        expect(isRouteMissing({ response: { status: 404, data: { code: "rest_no_route" } } })).toBe(true);
        // Un 404 de l'hébergement (page d'erreur, maintenance) est une panne.
        expect(isRouteMissing({ response: { status: 404 } })).toBe(false);
        expect(isRouteMissing({ response: { status: 404, data: "<html>Not Found</html>" } })).toBe(false);
        expect(isRouteMissing({ response: { status: 500, data: { code: "rest_no_route" } } })).toBe(false);
        expect(isRouteMissing(new Error("ECONNRESET"))).toBe(false);
        expect(isRouteMissing(null)).toBe(false);
    });
});

describe("relances inutiles", () => {
    it("ne relance pas quand les clés sont refusées (401)", async () => {
        const refused = Object.assign(new Error("401"), { response: { status: 401 } });
        expect(areKeysRefused(refused)).toBe(true);
        expect(areKeysRefused({ response: { status: 403 } })).toBe(false);
        const fn = vi.fn().mockRejectedValue(refused);
        await expect(withRetry(fn, { retries: 3, delayMs: 1 })).rejects.toBe(refused);
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it("ne relance pas quand les appels sont suspendus", async () => {
        const paused = new WooPausedError("suspendu");
        const fn = vi.fn().mockRejectedValue(paused);
        await expect(withRetry(fn, { retries: 3, delayMs: 1 })).rejects.toBe(paused);
        expect(fn).toHaveBeenCalledTimes(1);
    });
});

describe("pauseAfterFailure", () => {
    const refused = { response: { status: 401 } };

    it("en service : rien tant que la relance n'a pas échoué, puis 20 secondes pour cette nature d'appel", () => {
        expect(pauseAfterFailure(1)).toEqual({ ms: 0, allEndpoints: false });
        expect(pauseAfterFailure(2)).toEqual({ ms: 20_000, allEndpoints: false });
        expect(pauseAfterFailure(7)).toEqual({ ms: 20_000, allEndpoints: false });
    });

    it("build à mettre en ligne : une minute, une fois les quatre essais épuisés", () => {
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        expect(pauseAfterFailure(3)).toEqual({ ms: 0, allEndpoints: false });
        expect(pauseAfterFailure(4)).toEqual({ ms: 60_000, allEndpoints: false });
    });

    it("build d'essai et next dev : une minute pour toute l'API dès le premier échec", () => {
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        vi.stubEnv("WOO_ALLOW_EMPTY_BUILD", "1");
        expect(pauseAfterFailure(1)).toEqual({ ms: 60_000, allEndpoints: true });
        vi.unstubAllEnvs();
        vi.stubEnv("NODE_ENV", "development");
        expect(pauseAfterFailure(1)).toEqual({ ms: 60_000, allEndpoints: true });
    });

    it("clés refusées : pause immédiate pour toute l'API", () => {
        expect(pauseAfterFailure(1, refused)).toEqual({ ms: 20_000, allEndpoints: true });
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        expect(pauseAfterFailure(1, refused)).toEqual({ ms: 60_000, allEndpoints: true });
    });
});

describe("createSingleFlight", () => {
    it("ne lance qu'un appel pour des demandes simultanées", async () => {
        const singleFlight = createSingleFlight();
        let release!: (value: string) => void;
        const fn = vi.fn(() => new Promise<string>((resolve) => { release = resolve; }));

        const first = singleFlight("catalogue", fn);
        const second = singleFlight("catalogue", fn);
        release("ok");

        await expect(Promise.all([first, second])).resolves.toEqual(["ok", "ok"]);
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it("relance un appel une fois le précédent terminé, y compris après un échec", async () => {
        const singleFlight = createSingleFlight();
        const fn = vi.fn().mockRejectedValueOnce(new Error("500")).mockResolvedValue("ok");

        await expect(singleFlight("catalogue", fn)).rejects.toThrow("500");
        await expect(singleFlight("catalogue", fn)).resolves.toBe("ok");
        expect(fn).toHaveBeenCalledTimes(2);
    });

    it("ne mélange pas deux clés différentes", async () => {
        const singleFlight = createSingleFlight();
        const a = singleFlight("a", async () => "a");
        const b = singleFlight("b", async () => "b");
        await expect(Promise.all([a, b])).resolves.toEqual(["a", "b"]);
    });
});

describe("pannes pendant le rendu d'une page", () => {
    const failure = new Error("500");

    it("en service : l'erreur remonte (Next garde la dernière bonne page)", () => {
        expect(() => fallbackOutsideProduction([])(failure)).toThrow(failure);
        expect(wooRetryOptions()).toEqual({ retries: 1, delayMs: 300 });
    });

    it("build sans autre indication : l'erreur remonte (le build échoue), avec plusieurs essais", () => {
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        expect(isDeployBuild()).toBe(true);
        expect(() => fallbackOutsideProduction([])(failure)).toThrow(failure);
        expect(wooRetryOptions()).toEqual({ retries: 3, delayMs: 2000 });
    });

    it("build d'essai demandé (WOO_ALLOW_EMPTY_BUILD=1) : valeur de repli, un seul essai par appel", () => {
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        vi.stubEnv("WOO_ALLOW_EMPTY_BUILD", "1");
        expect(isScratchBuild()).toBe(true);
        expect(isDeployBuild()).toBe(false);
        expect(fallbackOutsideProduction(["repli"])(failure)).toEqual(["repli"]);
        expect(wooRetryOptions().retries).toBe(0);
    });

    it.each(["VERCEL", "VERCEL_ENV", "VERCEL_URL", "NOW_BUILDER"])(
        "sur Vercel (%s), WOO_ALLOW_EMPTY_BUILD est ignoré : le déploiement échoue",
        (name) => {
            vi.stubEnv("NEXT_PHASE", "phase-production-build");
            vi.stubEnv("WOO_ALLOW_EMPTY_BUILD", "1");
            vi.stubEnv(name, "1");
            expect(isScratchBuild()).toBe(false);
            expect(() => fallbackOutsideProduction([])(failure)).toThrow(failure);
            expect(wooRetryOptions()).toEqual({ retries: 3, delayMs: 2000 });
        },
    );

    it("WOO_ALLOW_EMPTY_BUILD=1 hors build (en service) : sans effet, l'erreur remonte", () => {
        vi.stubEnv("WOO_ALLOW_EMPTY_BUILD", "1");
        expect(isScratchBuild()).toBe(false);
        expect(() => fallbackOutsideProduction([])(failure)).toThrow(failure);
        expect(wooRetryOptions()).toEqual({ retries: 1, delayMs: 300 });
    });

    it("next dev : valeur de repli, pour travailler sans clés WooCommerce", () => {
        vi.stubEnv("NODE_ENV", "development");
        expect(mustSurfaceOutage()).toBe(false);
        expect(fallbackOutsideProduction(["repli"])(failure)).toEqual(["repli"]);
    });
});

describe("productFromCatalogueOrApi", () => {
    const product = { slug: "savon", name: "Savon" };
    const down = async () => { throw new Error("500"); };

    it("trouve le produit dans le catalogue sans autre appel", async () => {
        const bySlug = vi.fn();
        await expect(productFromCatalogueOrApi("savon", async () => [product], bySlug)).resolves.toEqual(product);
        expect(bySlug).not.toHaveBeenCalled();
    });

    it("interroge WooCommerce quand le produit n'est pas dans le catalogue", async () => {
        const fresh = { slug: "nouveau", name: "Nouveau" };
        await expect(productFromCatalogueOrApi("nouveau", async () => [product], async () => fresh)).resolves.toEqual(fresh);
        await expect(productFromCatalogueOrApi("inconnu", async () => [product], async () => null)).resolves.toBeNull();
    });

    it("interroge WooCommerce quand le catalogue est indisponible", async () => {
        await expect(productFromCatalogueOrApi("savon", down, async () => product)).resolves.toEqual(product);
    });

    it("signale une panne, pas un « introuvable », quand WooCommerce ne répond pas", async () => {
        await expect(productFromCatalogueOrApi("savon", down, down)).rejects.toBeInstanceOf(WooUnavailableError);
        await expect(productFromCatalogueOrApi("inconnu", async () => [product], down)).rejects.toBeInstanceOf(WooUnavailableError);
    });
});

// ─── Listes déduites du catalogue ────────────────────────────────────────────

function product(id: number, categories: { id: number; name: string; slug: string }[], extra: Partial<WooProduct> = {}): WooProduct {
    return { id, slug: `produit-${id}`, name: `Produit ${id}`, categories, featured: false, on_sale: false, ...extra } as WooProduct;
}

const SAVONS = { id: 10, name: "Savons d'Alep", slug: "savons-dalep" };
const SOINS = { id: 20, name: "Soins et Beauté", slug: "soins-et-beaute" };
const HUILES_VEGETALES = { id: 21, name: "Huiles végétales", slug: "huiles-vegetales" };

describe("productsInCategory", () => {
    const catalogue = [
        product(1, [SAVONS]),
        product(2, [SOINS]),
        product(3, [SAVONS, SOINS]),
        product(4, [HUILES_VEGETALES]),
    ];
    const tree = [
        { id: 10, slug: "savons-dalep", parent: 0 },
        { id: 20, slug: "soins-et-beaute", parent: 0 },
        { id: 21, slug: "huiles-vegetales", parent: 20 },
    ];

    it("garde les produits de la catégorie, dans l'ordre du catalogue", () => {
        expect(productsInCategory(catalogue, "savons-dalep").map((p) => p.id)).toEqual([1, 3]);
    });

    it("accepte les anciennes adresses et le nom de la catégorie", () => {
        expect(resolveCategorySlug("savons")).toBe("savons-dalep");
        expect(resolveCategorySlug("Compléments-Alimentaires")).toBe("complements");
        expect(productsInCategory(catalogue, "savons").map((p) => p.id)).toEqual([1, 3]);
        expect(productsInCategory(catalogue, "soins").map((p) => p.id)).toEqual([2, 3]);
        expect(productsInCategory(catalogue, "huiles-vegetales").map((p) => p.id)).toEqual([4]);
    });

    it("inclut les sous-catégories quand l'arborescence est connue, comme WooCommerce", () => {
        expect(productsInCategory(catalogue, "soins-et-beaute", tree).map((p) => p.id)).toEqual([2, 3, 4]);
        expect(productsInCategory(catalogue, "huiles-vegetales", tree).map((p) => p.id)).toEqual([4]);
    });

    it("renvoie une liste vide pour une catégorie sans produit", () => {
        expect(productsInCategory(catalogue, "miel", tree)).toEqual([]);
    });

    it("ne mélange pas deux catégories de même nom quand l'arborescence est connue", () => {
        const MIEL = { id: 30, name: "Miel", slug: "miel" };
        const MIEL_2 = { id: 31, name: "Miel", slug: "miel-2" };
        const list = [product(1, [MIEL]), product(2, [MIEL_2])];
        const known = [{ id: 30, slug: "miel", parent: 0 }, { id: 31, slug: "miel-2", parent: 0 }];
        expect(productsInCategory(list, "miel", known).map((p) => p.id)).toEqual([1]);
        expect(productsInCategory(list, "miel-2", known).map((p) => p.id)).toEqual([2]);
    });
});

describe("featuredProducts et promoProducts", () => {
    it("garde les produits mis en avant, 20 au plus", () => {
        const catalogue = Array.from({ length: 30 }, (_, i) => product(i + 1, [SAVONS], { featured: i % 2 === 0 }));
        expect(featuredProducts(catalogue).map((p) => p.id)).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29]);
        const all = Array.from({ length: 30 }, (_, i) => product(i + 1, [SAVONS], { featured: true }));
        expect(featuredProducts(all)).toHaveLength(20);
    });

    it("retombe sur les 8 plus récents quand rien n'est mis en avant", () => {
        const catalogue = Array.from({ length: 12 }, (_, i) => product(i + 1, [SAVONS]));
        expect(featuredProducts(catalogue).map((p) => p.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it("garde les promotions, 20 au plus", () => {
        const catalogue = Array.from({ length: 50 }, (_, i) => product(i + 1, [SAVONS], { on_sale: i >= 10 }));
        const promos = promoProducts(catalogue);
        expect(promos).toHaveLength(20);
        expect(promos[0].id).toBe(11);
        expect(promoProducts([product(1, [SAVONS])])).toEqual([]);
    });
});
