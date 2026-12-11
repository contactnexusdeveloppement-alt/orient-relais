import { beforeEach, describe, expect, it, vi } from "vitest";
import { WooUnavailableError, productBySlugOrFallback, withRetry } from "@/lib/woo-resilience";

// ─── Fonctions pures ─────────────────────────────────────────────────────────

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

describe("productBySlugOrFallback", () => {
    const product = { slug: "savon", name: "Savon" };

    it("ne consulte pas la liste quand l'API répond", async () => {
        const all = vi.fn();
        await expect(productBySlugOrFallback("savon", async () => product, all)).resolves.toEqual(product);
        await expect(productBySlugOrFallback("inconnu", async () => null, all)).resolves.toBeNull();
        expect(all).not.toHaveBeenCalled();
    });

    it("retombe sur la liste quand l'API est en panne", async () => {
        const down = async () => { throw new Error("500"); };
        await expect(productBySlugOrFallback("savon", down, async () => [product])).resolves.toEqual(product);
    });

    it("signale une panne, pas un « introuvable », quand le repli ne trouve rien", async () => {
        const down = async () => { throw new Error("500"); };
        await expect(productBySlugOrFallback("savon", down, async () => [])).rejects.toBeInstanceOf(WooUnavailableError);
        await expect(productBySlugOrFallback("savon", down, async () => { throw new Error("500"); })).rejects.toBeInstanceOf(WooUnavailableError);
    });
});

// ─── lib/woocommerce.ts avec une API simulée ─────────────────────────────────

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

// Hors de Next, pas de cache de données : on teste la logique, pas le cache.
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@woocommerce/woocommerce-rest-api", () => ({
    default: class {
        get = get;
    },
}));

const SAVON = { id: 1, slug: "savon-dalep", name: "Savon d&rsquo;Alep" };
type Params = { slug?: string };

async function loadModule() {
    vi.resetModules();
    return import("@/lib/woocommerce");
}

describe("fetchWooProductBySlug", () => {
    beforeEach(() => {
        get.mockReset();
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    it("renvoie le produit quand l'API répond", async () => {
        get.mockResolvedValue({ data: [{ ...SAVON }] });
        const { fetchWooProductBySlug } = await loadModule();
        const product = await fetchWooProductBySlug("savon-dalep");
        expect(product?.slug).toBe("savon-dalep");
        expect(product?.name).toBe("Savon d’Alep");
        expect(get).toHaveBeenCalledTimes(1);
    });

    it("renvoie null quand WooCommerce confirme que le produit n'existe pas", async () => {
        get.mockResolvedValue({ data: [] });
        const { fetchWooProductBySlug } = await loadModule();
        await expect(fetchWooProductBySlug("inconnu")).resolves.toBeNull();
        expect(get).toHaveBeenCalledTimes(1);
    });

    it("réessaie une fois après une coupure passagère", async () => {
        get.mockRejectedValueOnce(new Error("ECONNRESET")).mockResolvedValue({ data: [{ ...SAVON }] });
        const { fetchWooProductBySlug } = await loadModule();
        const product = await fetchWooProductBySlug("savon-dalep");
        expect(product?.slug).toBe("savon-dalep");
        expect(get).toHaveBeenCalledTimes(2);
    });

    it("retombe sur la liste des produits quand la recherche par slug reste en panne", async () => {
        get.mockImplementation(async (_endpoint: string, params: Params) => {
            if (params.slug) throw new Error("500");
            return { data: [{ ...SAVON }], headers: { "x-wp-totalpages": "1" } };
        });
        const { fetchWooProductBySlug } = await loadModule();
        const product = await fetchWooProductBySlug("savon-dalep");
        expect(product?.slug).toBe("savon-dalep");
    });

    it("lève une erreur de panne, et non null, quand toute l'API est en panne", async () => {
        get.mockRejectedValue(new Error("500"));
        const { fetchWooProductBySlug } = await loadModule();
        const { WooUnavailableError: Unavailable } = await import("@/lib/woo-resilience");
        await expect(fetchWooProductBySlug("savon-dalep")).rejects.toBeInstanceOf(Unavailable);
    });

    it("traite une réponse qui n'est pas une liste comme une panne", async () => {
        get.mockImplementation(async (_endpoint: string, params: Params) => {
            if (params.slug) return { data: { code: "internal_error" } };
            return { data: [{ ...SAVON }], headers: { "x-wp-totalpages": "1" } };
        });
        const { fetchWooProductBySlug } = await loadModule();
        const product = await fetchWooProductBySlug("savon-dalep");
        expect(product?.slug).toBe("savon-dalep");
    });
});
