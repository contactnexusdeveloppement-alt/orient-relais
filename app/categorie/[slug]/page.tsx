import { notFound } from "next/navigation";
import { fetchWooProductsByCategory, fetchWooCategoryBySlug } from "@/lib/woocommerce";
import type { WooCategory } from "@/lib/woocommerce-types";
import { CategoryProductGrid } from "@/components/shop/CategoryProductGrid";
import { CategoryHeroSplit } from "@/components/shop/CategoryHeroSplit";
import type { Metadata } from "next";
import { jsonLdScript } from "@/lib/json-ld";

// ─── Slug aliases (old URLs → real WooCommerce slugs) ─────────
const SLUG_ALIASES: Record<string, string> = {
    savons: "savons-dalep",
    soins: "soins-et-beaute",
    "complements-alimentaires": "complements",
    huiles: "huiles-essentielles",
};

function resolveSlug(slug: string): string {
    return SLUG_ALIASES[slug] || slug;
}

// Aucune page de cette route n'est générée pendant le build : chacune l'est à
// sa première visite, puis reste en cache (5 min, comme avant). Générer toutes
// les pages d'un coup pendant le build faisait tomber l'API WooCommerce et
// figeait des pages « introuvable » en noindex (SAV-2026-020).
export async function generateStaticParams() {
    return [];
}

// See app/produit/[slug]/page.tsx for why we do not export `revalidate` here:
// it would cause notFound() for unknown categories to return HTTP 200.
// Data caching still happens at the data layer (unstable_cache).

// ─── Fallback static images (used if WooCommerce has no image) ─
const FALLBACK_IMAGES: Record<string, string> = {
    "savons-dalep": "/images/categories/savons-alep-v2.webp",
    "huiles-essentielles": "/images/categories/huiles-essentielles-v2.webp",
    complements: "/images/categories/complements-alimentaires-v2.webp",
    "soins-et-beaute": "/images/categories/soins-cosmetiques-v3.webp",
    coffrets: "/images/categories/coffrets-cadeaux-v2.webp",
    "epicerie-orientale": "/images/categories/soins-cosmetiques-v3.webp",
    miel: "/images/categories/complements-alimentaires-v2.webp",
    accessoires: "/images/categories/coffrets-cadeaux-v2.webp",
    "idees-cadeaux": "/images/categories/coffrets-cadeaux-v2.webp",
};

// ─── Known categories fallback (used when WooCommerce API is down) ─
const KNOWN_CATEGORIES: Record<string, { name: string; description: string }> = {
    "savons-dalep": { name: "Savons d'Alep", description: "Découvrez notre sélection de savons d'Alep authentiques Najel, dont une référence certifiée bio, fabriqués selon la tradition : huile d'olive et huile de baie de laurier, saponifiées au chaudron." },
    "huiles-essentielles": { name: "Huiles Essentielles", description: "Nos huiles essentielles, dont une gamme bio Terra Etica, pour votre bien-être au quotidien et l'aromathérapie familiale." },
    complements: { name: "Compléments", description: "Compléments alimentaires, dont de nombreuses références bio, et plantes de la tradition ayurvédique : moringa, curcuma, guduchi, huile de nigelle." },
    "soins-et-beaute": { name: "Soins et Beauté", description: "Révélez votre beauté naturelle avec nos cosmétiques bio et soins éthiques — crèmes visage, huiles végétales, gommages, baumes." },
    coffrets: { name: "Coffrets", description: "Nos coffrets cadeaux composés de produits naturels et bio, parfaits pour offrir." },
    "epicerie-orientale": { name: "Épicerie Orientale", description: "Découvrez nos produits d'épicerie orientale authentiques et savoureux." },
    miel: { name: "Miel", description: "Miels naturels et purs, récoltés avec soin pour préserver toutes leurs qualités." },
    accessoires: { name: "Accessoires", description: "Accessoires naturels pour accompagner vos rituels de soin au quotidien." },
    "idees-cadeaux": { name: "Idées Cadeaux", description: "Trouvez le cadeau parfait parmi notre sélection de produits naturels." },
};

// ─── Catégorie WooCommerce, avec repli en cas de panne ─
// `null` : la catégorie n'existe pas, ou WooCommerce est en panne et nous avons
// des textes de secours pour elle. Pour une catégorie sans textes de secours,
// une panne remonte en erreur : ce n'est pas un vrai « introuvable », et Next
// garde la dernière bonne version de la page.
async function loadCategory(slug: string): Promise<WooCategory | null> {
    try {
        return await fetchWooCategoryBySlug(slug);
    } catch (error) {
        if (KNOWN_CATEGORIES[slug]) return null;
        throw error;
    }
}

// ─── Metadata ─────────────────────────────────────────────────
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const slug = resolveSlug((await params).slug);
    const wooCategory = await loadCategory(slug);
    const fallback = KNOWN_CATEGORIES[slug];

    if (!wooCategory && !fallback) {
        // Triggers Next's real 404 response so invalid category slugs do
        // not become soft-404s indexed by Google.
        notFound();
    }

    const name = wooCategory?.name || fallback?.name || slug;
    const rawDesc = wooCategory?.description || fallback?.description || "";
    const plainDesc = rawDesc.replace(/<[^>]+>/g, "").trim();
    const description =
        plainDesc.slice(0, 155) ||
        `Découvrez notre sélection de ${name.toLowerCase()} bio et naturels. Livraison offerte dès 39€.`;

    return {
        title: `${name} : notre sélection`,
        description,
        alternates: { canonical: `/categorie/${slug}` },
        openGraph: {
            title: `${name} — Orient Relais`,
            description,
            url: `https://www.orient-relais.com/categorie/${slug}`,
            type: "website",
        },
    };
}

// ─── Page ─────────────────────────────────────────────────────
export default async function CategoryPage({ params }: { params: Promise<{ slug: string }> }) {
    const rawSlug = (await params).slug;
    const slug = resolveSlug(rawSlug);

    // Fetch category info from WooCommerce
    const wooCategory = await loadCategory(slug);

    // If API fails but it's a known category, use fallback data instead of 404
    const knownFallback = KNOWN_CATEGORIES[slug];
    if (!wooCategory && !knownFallback) {
        notFound();
    }

    const categoryName = wooCategory?.name || knownFallback?.name || slug;
    const categoryDescription = wooCategory?.description || knownFallback?.description || "";

    // Use WooCommerce image if set, otherwise fall back to static
    const bannerImage = wooCategory?.image?.src || FALLBACK_IMAGES[slug] || "/images/categories/savons-alep-v2.webp";

    const products = await fetchWooProductsByCategory(slug);

    const breadcrumbJsonLd = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
            { "@type": "ListItem", position: 1, name: "Accueil", item: "https://www.orient-relais.com" },
            { "@type": "ListItem", position: 2, name: "Boutique", item: "https://www.orient-relais.com/boutique" },
            { "@type": "ListItem", position: 3, name: categoryName, item: `https://www.orient-relais.com/categorie/${slug}` },
        ],
    };

    const itemListJsonLd = {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: `${categoryName} — Orient Relais`,
        numberOfItems: products.length,
        itemListElement: products.slice(0, 30).map((p, i) => ({
            "@type": "ListItem",
            position: i + 1,
            url: `https://www.orient-relais.com/produit/${p.slug}`,
            name: p.name,
        })),
    };

    // Strip HTML from WooCommerce description so it renders as plain intro text
    const plainDescription = categoryDescription.replace(/<[^>]+>/g, "").trim();

    return (
        <div className="flex flex-col bg-white">
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: jsonLdScript([breadcrumbJsonLd, itemListJsonLd]) }}
            />
            {/* Split Hero Banner — image comes from WooCommerce */}
            <CategoryHeroSplit
                title={categoryName}
                description={categoryDescription}
                image={bannerImage}
            />

            <div className="container mx-auto px-4 py-8 md:py-16">
                {plainDescription && (
                    <section className="max-w-3xl mx-auto mb-10 md:mb-14 text-stone-600 text-base leading-relaxed space-y-3">
                        <p>{plainDescription}</p>
                    </section>
                )}
                <CategoryProductGrid
                    category={slug}
                    products={products}
                    productCount={products.length}
                />
            </div>
        </div>
    );
}
