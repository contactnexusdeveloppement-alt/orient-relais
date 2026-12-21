/**
 * Listes déduites du catalogue complet (SAV-2026-020).
 *
 * Le site charge le catalogue une seule fois et en tire les catégories, les
 * produits mis en avant et les promotions, au lieu d'un appel WooCommerce par
 * page. Fonctions pures, sans dépendance à Next, pour pouvoir être testées.
 */
import type { WooCategory, WooProduct } from "@/lib/woocommerce-types";

/** Anciennes adresses de catégories → slug réel dans WooCommerce. */
const CATEGORY_ALIASES: Record<string, string> = {
    savons: "savons-dalep",
    huiles: "huiles-essentielles",
    "complements-alimentaires": "complements",
    soins: "soins-et-beaute",
};

const removeAccents = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function resolveCategorySlug(slug: string): string {
    const normalized = removeAccents(slug.toLowerCase());
    return CATEGORY_ALIASES[normalized] ?? normalized;
}

type CategoryNode = Pick<WooCategory, "id" | "slug" | "parent">;

/**
 * Produits d'une catégorie, dans l'ordre du catalogue.
 *
 * Même résultat que `?category=ID` côté WooCommerce : si l'arborescence est
 * fournie, les produits rangés dans une sous-catégorie sont inclus.
 */
export function productsInCategory(
    products: WooProduct[],
    categorySlug: string,
    categories: CategoryNode[] = [],
): WooProduct[] {
    const target = resolveCategorySlug(categorySlug);

    const ids = new Set<number>();
    const root = categories.find((category) => removeAccents(category.slug || "") === target);
    if (root) {
        const queue = [root.id];
        while (queue.length > 0) {
            const id = queue.pop()!;
            if (ids.has(id)) continue;
            ids.add(id);
            for (const category of categories) {
                if (category.parent === id) queue.push(category.id);
            }
        }
    }

    return products.filter((product) =>
        product.categories.some((category) => {
            if (ids.has(category.id)) return true;
            const slug = removeAccents(category.slug || "");
            const name = removeAccents((category.name || "").toLowerCase()).replace(/ /g, "-");
            return slug === target || name === target;
        }),
    );
}

/**
 * Produits mis en avant (20 au plus), sinon les 8 plus récents.
 * Le catalogue est trié du plus récent au plus ancien, comme les anciens appels.
 */
export function featuredProducts(products: WooProduct[]): WooProduct[] {
    const featured = products.filter((product) => product.featured).slice(0, 20);
    return featured.length > 0 ? featured : products.slice(0, 8);
}

/** Produits en promotion (20 au plus). */
export function promoProducts(products: WooProduct[]): WooProduct[] {
    return products.filter((product) => product.on_sale).slice(0, 20);
}
