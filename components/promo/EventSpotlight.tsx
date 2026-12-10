import Link from "next/link";
import { Gift, Snowflake, Sparkles, TreePine } from "lucide-react";
import { getActiveCampaign } from "./campaigns";
import { ExpiresAfter } from "./ExpiresAfter";

/**
 * Bloc d'annonce d'événement sur la page d'accueil (ex. marché de Noël).
 *
 * Composant serveur : s'affiche uniquement si la campagne active porte un
 * `spotlight`. Même gate de date que la bannière (campaigns.ts), donc il
 * disparaît tout seul à la fin de la campagne ; ExpiresAfter couvre le cas
 * d'une page d'accueil restée en cache.
 *
 * Aucune image : décor en icônes et dégradés, donc aucun impact sur le LCP.
 */
export function EventSpotlight() {
    const campaign = getActiveCampaign();
    if (!campaign?.spotlight) return null;

    const { eyebrow, heading, days, text, items, links, footnote } = campaign.spotlight;
    const [primaryLink, ...otherLinks] = links;

    return (
        <ExpiresAfter endDate={campaign.endDate}>
            <section
                aria-labelledby="event-spotlight-title"
                className="relative overflow-hidden bg-gradient-to-b from-[#0f2822] via-[#1a3c34] to-[#0f2822] text-white"
            >
                {/* Décor : purement visuel, masqué aux lecteurs d'écran */}
                <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                    <div className="absolute -top-24 left-1/2 h-64 w-[36rem] max-w-full -translate-x-1/2 rounded-full bg-amber-300/10 blur-3xl" />
                    <Snowflake className="absolute left-[6%] top-8 h-6 w-6 text-white/15" />
                    <Sparkles className="absolute right-[8%] top-10 h-7 w-7 text-amber-300/30" />
                    <Snowflake className="absolute right-[18%] bottom-10 h-5 w-5 text-white/10" />
                    <Gift className="absolute left-[12%] bottom-8 h-8 w-8 text-amber-300/20" />
                </div>

                <div className="container relative mx-auto px-4 py-12 md:py-16 text-center">
                    <p className="inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-white/5 px-4 py-1.5 text-xs md:text-sm font-bold uppercase tracking-widest text-amber-300">
                        <TreePine className="h-4 w-4" aria-hidden="true" />
                        {eyebrow}
                    </p>

                    <h2
                        id="event-spotlight-title"
                        className="mx-auto mt-5 max-w-3xl font-serif text-3xl md:text-5xl font-bold leading-tight"
                    >
                        {heading}
                    </h2>

                    <ul className="mt-7 flex justify-center gap-3 md:gap-4">
                        {days.map(({ weekday, day, month }) => (
                            <li
                                key={day}
                                className="w-[5.75rem] md:w-28 rounded-2xl border border-amber-300/30 bg-white/10 px-2 py-3 md:py-4"
                            >
                                <span className="block text-[11px] md:text-xs font-bold uppercase tracking-wider text-amber-200">
                                    {weekday}
                                </span>
                                <span className="my-1 block font-serif text-4xl md:text-5xl font-bold leading-none">
                                    {day}
                                </span>
                                <span className="block text-xs md:text-sm text-stone-200">{month}</span>
                            </li>
                        ))}
                    </ul>

                    <p className="mx-auto mt-7 max-w-xl text-base md:text-lg leading-relaxed text-stone-100">
                        {text}
                    </p>

                    {items && items.length > 0 && (
                        <ul className="mx-auto mt-4 flex max-w-2xl flex-wrap justify-center gap-2">
                            {items.map((item) => (
                                <li
                                    key={item}
                                    className="rounded-full border border-amber-300/40 bg-white/10 px-3 py-1.5 text-sm md:text-base font-medium text-white"
                                >
                                    {item}
                                </li>
                            ))}
                        </ul>
                    )}

                    <div className="mt-7 flex flex-col sm:flex-row items-center justify-center gap-3">
                        {primaryLink && (
                            <Link
                                href={primaryLink.href}
                                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-amber-400 px-6 py-3 font-bold text-stone-900 shadow-lg shadow-black/20 transition-colors hover:bg-amber-300"
                            >
                                <Gift className="h-4 w-4" aria-hidden="true" />
                                {primaryLink.label}
                            </Link>
                        )}
                        {otherLinks.map((link) => (
                            <Link
                                key={link.href}
                                href={link.href}
                                className="inline-flex w-full sm:w-auto items-center justify-center rounded-xl border border-white/50 px-6 py-3 font-bold text-white transition-colors hover:bg-white hover:text-stone-900"
                            >
                                {link.label}
                            </Link>
                        ))}
                    </div>

                    {footnote && <p className="mt-5 text-sm text-stone-300">{footnote}</p>}
                </div>
            </section>
        </ExpiresAfter>
    );
}
