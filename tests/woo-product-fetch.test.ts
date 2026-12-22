import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ─── lib/woocommerce.ts et lib/woocommerce-brands.ts avec une API simulée ────
//
// SAV-2026-020 : une panne de WooCommerce ne doit jamais devenir une liste vide,
// un produit « introuvable » ou une liste de marques par défaut.

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

// Hors de Next, pas de cache de données : on teste la logique, pas le cache.
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@woocommerce/woocommerce-rest-api", () => ({
    default: class {
        get = get;
    },
}));

type Params = { slug?: string; page?: number };
type Reply = unknown | (() => unknown);

const SAVONS = { id: 10, name: "Savons d&rsquo;Alep", slug: "savons-dalep", parent: 0 };
const SOINS = { id: 20, name: "Soins et Beauté", slug: "soins-et-beaute", parent: 0 };
const HUILES_VEGETALES = { id: 21, name: "Huiles végétales", slug: "huiles-vegetales", parent: 20 };
const NON_CLASSE = { id: 1, name: "Non classé", slug: "non-classe", parent: 0 };

const SAVON = {
    id: 1, slug: "savon-dalep", name: "Savon d&rsquo;Alep", featured: true, on_sale: false,
    categories: [SAVONS], attributes: [{ name: "Marque", options: ["Najel"] }],
};
const HUILE = {
    id: 2, slug: "huile-de-nigelle", name: "Huile de nigelle", featured: false, on_sale: true,
    categories: [HUILES_VEGETALES], attributes: [{ name: "Marque", options: ["Ayur-vana"] }],
};
const CREME = {
    id: 3, slug: "creme-visage", name: "Crème visage", featured: false, on_sale: true,
    categories: [SOINS], attributes: [],
};
const CATALOGUE = [SAVON, HUILE, CREME];

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const httpError = (status: number, code?: string) =>
    Object.assign(new Error(`HTTP ${status}`), { response: { status, data: code ? { code } : undefined } });
/** WordPress répond, mais la route n'existe pas (extension absente). */
const routeMissing = () => httpError(404, "rest_no_route");
const fail = (error: unknown = new Error("500")) => () => { throw error; };

/** Route les appels simulés. Une fonction est appelée à chaque requête (panne, réponse variable). */
function mockWoo(routes: { products?: Reply; bySlug?: Reply; categories?: Reply; brands?: Reply }) {
    const reply = (value: Reply) => {
        const data = typeof value === "function" ? (value as () => unknown)() : value;
        return { data: copy(data), headers: { "x-wp-totalpages": "1" } };
    };
    get.mockImplementation(async (endpoint: string, params: Params = {}) => {
        if (endpoint === "products/categories") return reply(routes.categories ?? fail());
        if (endpoint === "products/brands") return reply(routes.brands ?? fail());
        if (endpoint === "products" && params.slug) return reply(routes.bySlug ?? fail());
        if (endpoint === "products") return reply(routes.products ?? fail());
        throw new Error(`Appel inattendu : ${endpoint}`);
    });
}

const calls = (endpoint: string, predicate: (params: Params) => boolean = () => true) =>
    get.mock.calls.filter(([e, p]) => e === endpoint && predicate((p ?? {}) as Params)).length;
const catalogueCalls = () => calls("products", (p) => !p.slug);
const bySlugCalls = () => calls("products", (p) => Boolean(p.slug));

async function loadModule() {
    vi.resetModules();
    return import("@/lib/woocommerce");
}

async function loadBrands() {
    vi.resetModules();
    return import("@/lib/woocommerce-brands");
}

/** Attend la fin de la promesse en faisant avancer les délais de relance. */
async function settle<T>(promise: Promise<T>): Promise<{ value?: T; error?: unknown }> {
    const outcome = promise.then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
    );
    await vi.runAllTimersAsync();
    return outcome;
}

beforeEach(() => {
    get.mockReset();
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("fetchWooProducts (catalogue)", () => {
    it("renvoie le catalogue et décode les noms", async () => {
        mockWoo({ products: CATALOGUE });
        const { fetchWooProducts } = await loadModule();
        const { value } = await settle(fetchWooProducts());
        expect(value?.map((p) => p.slug)).toEqual(["savon-dalep", "huile-de-nigelle", "creme-visage"]);
        expect(value?.[0].name).toBe("Savon d’Alep");
    });

    it("lit toutes les pages du catalogue", async () => {
        get.mockImplementation(async (_endpoint: string, params: Params) => ({
            data: copy(params.page === 1 ? [SAVON, HUILE] : [CREME]),
            headers: { "x-wp-totalpages": "2" },
        }));
        const { fetchWooProducts } = await loadModule();
        const { value } = await settle(fetchWooProducts());
        expect(value).toHaveLength(3);
        expect(get).toHaveBeenCalledTimes(2);
    });

    it("réessaie une fois après une coupure passagère", async () => {
        let attempts = 0;
        mockWoo({ products: () => { if (++attempts === 1) throw new Error("ECONNRESET"); return CATALOGUE; } });
        const { fetchWooProducts } = await loadModule();
        const { value } = await settle(fetchWooProducts());
        expect(value).toHaveLength(3);
        expect(catalogueCalls()).toBe(2);
    });

    it("lève une erreur, jamais une liste vide, quand WooCommerce est en panne", async () => {
        mockWoo({ products: fail() });
        const { fetchWooProducts } = await loadModule();
        const { value, error } = await settle(fetchWooProducts());
        expect(value).toBeUndefined();
        expect(error).toBeInstanceOf(Error);
    });

    it("traite une réponse 200 qui n'est pas une liste comme une panne", async () => {
        mockWoo({ products: { code: "internal_error" } });
        const { fetchWooProducts } = await loadModule();
        const { WooUnavailableError } = await import("@/lib/woo-resilience");
        const { error } = await settle(fetchWooProducts());
        expect(error).toBeInstanceOf(WooUnavailableError);
        expect(catalogueCalls()).toBe(2);
    });

    it("traite un catalogue vide comme une panne", async () => {
        mockWoo({ products: [] });
        const { fetchWooProducts } = await loadModule();
        const { WooUnavailableError } = await import("@/lib/woo-resilience");
        const { error } = await settle(fetchWooProducts());
        expect(error).toBeInstanceOf(WooUnavailableError);
        expect(catalogueCalls()).toBe(2);
    });

    it("ne rappelle pas WooCommerce pour des demandes rapprochées ou simultanées", async () => {
        mockWoo({ products: CATALOGUE, categories: [SAVONS, SOINS, HUILES_VEGETALES] });
        const { fetchWooProducts, fetchWooProductsByCategory, getPromoWooProducts } = await loadModule();
        await settle(Promise.all([fetchWooProducts(), fetchWooProductsByCategory("soins"), getPromoWooProducts()]));
        await settle(fetchWooProducts());
        expect(catalogueCalls()).toBe(1);
    });

    it("build d'essai (clés factices) : listes vides pour que le build compile, sans insister auprès du site réel", async () => {
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        vi.stubEnv("WOO_ALLOW_EMPTY_BUILD", "1");
        mockWoo({});
        const { fetchWooProducts, fetchWooCategories, fetchWooProductsByCategory } = await loadModule();
        expect((await settle(fetchWooProducts())).value).toEqual([]);
        expect((await settle(fetchWooCategories())).value).toEqual([]);
        expect((await settle(fetchWooProductsByCategory("savons"))).value).toEqual([]);
        expect((await settle(fetchWooProducts())).value).toEqual([]);
        // Un seul appel est parti : après le premier échec, les suivants sont suspendus.
        expect(get).toHaveBeenCalledTimes(1);
    });

    it("build à mettre en ligne : l'erreur remonte pour faire échouer le déploiement", async () => {
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        mockWoo({ products: fail() });
        const { fetchWooProducts } = await loadModule();
        const { value, error } = await settle(fetchWooProducts());
        expect(value).toBeUndefined();
        expect(error).toBeInstanceOf(Error);
        expect(catalogueCalls()).toBe(4);
    });

    it("en service, pendant une panne, n'insiste pas : un essai toutes les 20 secondes", async () => {
        let down = true;
        mockWoo({ products: () => { if (down) throw new Error("500"); return CATALOGUE; } });
        const { fetchWooProducts } = await loadModule();
        const { WooPausedError } = await import("@/lib/woo-resilience");

        expect((await settle(fetchWooProducts())).error).toBeInstanceOf(Error);
        expect(catalogueCalls()).toBe(2);

        // Les pages suivantes n'appellent plus l'hébergement : erreur immédiate.
        for (let i = 0; i < 5; i++) {
            expect((await settle(fetchWooProducts())).error).toBeInstanceOf(WooPausedError);
        }
        expect(catalogueCalls()).toBe(2);

        // 20 secondes plus tard, toujours en panne : un seul essai, pas de relance.
        await vi.advanceTimersByTimeAsync(20_000);
        expect((await settle(fetchWooProducts())).error).toBeInstanceOf(Error);
        expect(catalogueCalls()).toBe(3);

        // WooCommerce revient : le premier appel après la pause réussit.
        down = false;
        await vi.advanceTimersByTimeAsync(20_000);
        expect((await settle(fetchWooProducts())).value).toHaveLength(3);
        expect(catalogueCalls()).toBe(4);
    });

    it("une coupure rattrapée par la relance ne suspend rien", async () => {
        let attempts = 0;
        mockWoo({ products: () => { if (++attempts === 1) throw new Error("ECONNRESET"); return CATALOGUE; }, categories: [SAVONS] });
        const { fetchWooProducts, fetchWooCategories } = await loadModule();
        expect((await settle(fetchWooProducts())).value).toHaveLength(3);
        expect((await settle(fetchWooCategories())).value).toHaveLength(1);
    });

    it("clés refusées (401) : un seul appel, puis plus rien pendant la pause", async () => {
        mockWoo({ products: fail(httpError(401)), categories: fail(httpError(401)) });
        const { fetchWooProducts, fetchWooCategories } = await loadModule();
        expect((await settle(fetchWooProducts())).error).toBeInstanceOf(Error);
        expect((await settle(fetchWooCategories())).error).toBeInstanceOf(Error);
        expect((await settle(fetchWooProducts())).error).toBeInstanceOf(Error);
        expect(get).toHaveBeenCalledTimes(1);
    });
});

describe("fetchWooProductBySlug", () => {
    it("trouve le produit dans le catalogue, sans appel par produit", async () => {
        mockWoo({ products: CATALOGUE });
        const { fetchWooProductBySlug } = await loadModule();
        const { value } = await settle(fetchWooProductBySlug("savon-dalep"));
        expect(value?.slug).toBe("savon-dalep");
        expect(value?.name).toBe("Savon d’Alep");
        expect(bySlugCalls()).toBe(0);
    });

    it("interroge WooCommerce pour un produit absent du catalogue en cache", async () => {
        const nouveau = { ...SAVON, id: 99, slug: "nouveau-savon" };
        mockWoo({ products: CATALOGUE, bySlug: [nouveau] });
        const { fetchWooProductBySlug } = await loadModule();
        const { value } = await settle(fetchWooProductBySlug("nouveau-savon"));
        expect(value?.id).toBe(99);
        expect(bySlugCalls()).toBe(1);
    });

    it("renvoie null quand WooCommerce confirme que le produit n'existe pas", async () => {
        mockWoo({ products: CATALOGUE, bySlug: [] });
        const { fetchWooProductBySlug } = await loadModule();
        const { value, error } = await settle(fetchWooProductBySlug("inconnu"));
        expect(error).toBeUndefined();
        expect(value).toBeNull();
    });

    it("interroge WooCommerce pour ce produit quand le catalogue est en panne", async () => {
        mockWoo({ products: fail(), bySlug: [SAVON] });
        const { fetchWooProductBySlug } = await loadModule();
        const { value } = await settle(fetchWooProductBySlug("savon-dalep"));
        expect(value?.slug).toBe("savon-dalep");
    });

    it("un catalogue en panne ne suspend pas la demande d'un produit seul", async () => {
        mockWoo({ products: fail(), bySlug: [SAVON] });
        const { fetchWooProducts, fetchWooProductBySlug } = await loadModule();
        expect((await settle(fetchWooProducts())).error).toBeInstanceOf(Error);
        expect((await settle(fetchWooProductBySlug("savon-dalep"))).value?.slug).toBe("savon-dalep");
        expect(catalogueCalls()).toBe(2);
        expect(bySlugCalls()).toBe(1);
    });

    it("lève une erreur de panne, et non null, quand toute l'API est en panne", async () => {
        mockWoo({});
        const { fetchWooProductBySlug } = await loadModule();
        const { WooUnavailableError } = await import("@/lib/woo-resilience");
        const { value, error } = await settle(fetchWooProductBySlug("savon-dalep"));
        expect(value).toBeUndefined();
        expect(error).toBeInstanceOf(WooUnavailableError);
    });

    it("ne déclare pas « introuvable » sur une réponse 200 qui n'est pas une liste", async () => {
        mockWoo({ products: CATALOGUE, bySlug: { code: "internal_error" } });
        const { fetchWooProductBySlug } = await loadModule();
        const { WooUnavailableError } = await import("@/lib/woo-resilience");
        const { error } = await settle(fetchWooProductBySlug("inconnu"));
        expect(error).toBeInstanceOf(WooUnavailableError);
    });
});

describe("listes tirées du catalogue", () => {
    it("produits d'une catégorie, sous-catégories comprises, sans appel par catégorie", async () => {
        mockWoo({ products: CATALOGUE, categories: [NON_CLASSE, SAVONS, SOINS, HUILES_VEGETALES] });
        const { fetchWooProductsByCategory } = await loadModule();
        expect((await settle(fetchWooProductsByCategory("savons"))).value?.map((p) => p.id)).toEqual([1]);
        expect((await settle(fetchWooProductsByCategory("soins-et-beaute"))).value?.map((p) => p.id)).toEqual([2, 3]);
        expect((await settle(fetchWooProductsByCategory("miel"))).value).toEqual([]);
        expect(catalogueCalls()).toBe(1);
        expect(calls("products/categories")).toBeLessThanOrEqual(3);
    });

    it("produits d'une catégorie même si la liste des catégories est en panne", async () => {
        mockWoo({ products: CATALOGUE, categories: fail() });
        const { fetchWooProductsByCategory } = await loadModule();
        const { value } = await settle(fetchWooProductsByCategory("soins-et-beaute"));
        expect(value?.map((p) => p.id)).toEqual([3]);
    });

    it("une panne du catalogue remonte : pas de catégorie vide", async () => {
        mockWoo({ products: fail(), categories: [SAVONS] });
        const { fetchWooProductsByCategory } = await loadModule();
        const { value, error } = await settle(fetchWooProductsByCategory("savons"));
        expect(value).toBeUndefined();
        expect(error).toBeInstanceOf(Error);
    });

    it("produits mis en avant et promotions", async () => {
        mockWoo({ products: CATALOGUE });
        const { getFeaturedWooProducts, getPromoWooProducts } = await loadModule();
        expect((await settle(getFeaturedWooProducts())).value?.map((p) => p.id)).toEqual([1]);
        expect((await settle(getPromoWooProducts())).value?.map((p) => p.id)).toEqual([2, 3]);
        expect(catalogueCalls()).toBe(1);
    });

    it("une panne remonte aussi pour l'accueil : pas de carrousel vide", async () => {
        mockWoo({ products: fail() });
        const { getFeaturedWooProducts, getPromoWooProducts } = await loadModule();
        expect((await settle(getFeaturedWooProducts())).error).toBeInstanceOf(Error);
        expect((await settle(getPromoWooProducts())).error).toBeInstanceOf(Error);
    });
});

describe("catégories", () => {
    it("liste les catégories sans « Non classé » et décode les noms", async () => {
        mockWoo({ categories: [NON_CLASSE, SAVONS, SOINS] });
        const { fetchWooCategories } = await loadModule();
        const { value } = await settle(fetchWooCategories());
        expect(value?.map((c) => c.slug)).toEqual(["savons-dalep", "soins-et-beaute"]);
        expect(value?.[0].name).toBe("Savons d’Alep");
    });

    it("trouve une catégorie par slug dans la liste, null si elle n'existe pas", async () => {
        mockWoo({ categories: [NON_CLASSE, SAVONS, SOINS] });
        const { fetchWooCategoryBySlug } = await loadModule();
        expect((await settle(fetchWooCategoryBySlug("soins-et-beaute"))).value?.id).toBe(20);
        expect((await settle(fetchWooCategoryBySlug("non-classe"))).value?.id).toBe(1);
        expect((await settle(fetchWooCategoryBySlug("inconnue"))).value).toBeNull();
    });

    it("ignore les majuscules et les accents du slug, comme WordPress", async () => {
        mockWoo({ categories: [NON_CLASSE, SAVONS, SOINS] });
        const { fetchWooCategoryBySlug } = await loadModule();
        expect((await settle(fetchWooCategoryBySlug("Savons-Dalep"))).value?.id).toBe(10);
        expect((await settle(fetchWooCategoryBySlug("soins-et-beauté"))).value?.id).toBe(20);
    });

    it("lève une erreur, jamais une liste vide ni null, quand WooCommerce est en panne", async () => {
        for (const categories of [fail(), { code: "internal_error" }, []]) {
            get.mockReset();
            mockWoo({ categories });
            const { fetchWooCategories, fetchWooCategoryBySlug } = await loadModule();
            const list = await settle(fetchWooCategories());
            expect(list.value).toBeUndefined();
            expect(list.error).toBeInstanceOf(Error);
            const one = await settle(fetchWooCategoryBySlug("savons-dalep"));
            expect(one.value).toBeUndefined();
            expect(one.error).toBeInstanceOf(Error);
        }
    });
});

describe("fetchWooBrands", () => {
    const TAXONOMY = [
        { id: 2, name: "Najel", slug: "najel", description: "Savons", count: 39, image: { src: "https://exemple.test/najel.png" } },
        { id: 1, name: "Ayur-vana", slug: "ayur-vana", description: "", count: 11, image: null },
    ];

    it("renvoie les marques de la taxonomie, triées", async () => {
        mockWoo({ brands: TAXONOMY });
        const { fetchWooBrands } = await loadBrands();
        const { value } = await settle(fetchWooBrands());
        expect(value?.map((b) => b.slug)).toEqual(["ayur-vana", "najel"]);
        expect(value?.[1]).toMatchObject({ count: 39, image: "https://exemple.test/najel.png" });
    });

    it("lit l'attribut « Marque » des produits quand WordPress n'a pas de route des marques", async () => {
        mockWoo({ brands: fail(routeMissing()), products: CATALOGUE });
        const { fetchWooBrands } = await loadBrands();
        const { value } = await settle(fetchWooBrands());
        expect(value?.map((b) => b.slug)).toEqual(["ayur-vana", "najel"]);
        expect(calls("products/brands")).toBe(1);
    });

    it("lève une erreur en cas de panne : ni liste vide ni marques par défaut", async () => {
        for (const brands of [fail(httpError(500)), fail(new Error("ECONNRESET")), { code: "internal_error" }]) {
            get.mockReset();
            mockWoo({ brands, products: CATALOGUE });
            const { fetchWooBrands } = await loadBrands();
            const { value, error } = await settle(fetchWooBrands());
            expect(value).toBeUndefined();
            expect(error).toBeInstanceOf(Error);
            expect(calls("products/brands")).toBe(2);
        }
    });

    it("lit l'attribut « Marque » quand la boutique n'a vraiment aucune marque", async () => {
        mockWoo({ brands: [], products: CATALOGUE });
        const { fetchWooBrands } = await loadBrands();
        const { value } = await settle(fetchWooBrands());
        expect(value?.map((b) => b.slug)).toEqual(["ayur-vana", "najel"]);
    });

    it("liste de marques vide ou route absente alors que des produits portent une marque : panne, pas « Najel » seule", async () => {
        const withBrand = CATALOGUE.map((product) => ({ ...product, brands: [{ id: 2, name: "Najel", slug: "najel" }] }));
        for (const brands of [[], fail(routeMissing())]) {
            get.mockReset();
            mockWoo({ brands, products: withBrand });
            const { fetchWooBrands } = await loadBrands();
            const { WooUnavailableError } = await import("@/lib/woo-resilience");
            const { value, error } = await settle(fetchWooBrands());
            expect(value).toBeUndefined();
            expect(error).toBeInstanceOf(WooUnavailableError);
        }
    });

    it("un 404 qui ne vient pas de WordPress est une panne", async () => {
        mockWoo({ brands: fail(httpError(404)), products: CATALOGUE });
        const { fetchWooBrands } = await loadBrands();
        const { value, error } = await settle(fetchWooBrands());
        expect(value).toBeUndefined();
        expect(error).toBeInstanceOf(Error);
        expect(calls("products/brands")).toBe(2);
    });

    it("lève une erreur si la route des marques manque et que le catalogue est en panne", async () => {
        mockWoo({ brands: fail(routeMissing()), products: fail() });
        const { fetchWooBrands } = await loadBrands();
        const { value, error } = await settle(fetchWooBrands());
        expect(value).toBeUndefined();
        expect(error).toBeInstanceOf(Error);
    });
});
