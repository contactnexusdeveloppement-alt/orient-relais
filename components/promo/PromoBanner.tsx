import { getActiveCampaign } from "./campaigns";
import { ExpiresAfter } from "./ExpiresAfter";
import { PromoBannerClient } from "./PromoBannerClient";

/**
 * Bannière promo site-wide.
 *
 * Composant serveur : sélectionne la campagne active aujourd'hui (date
 * Europe/Paris, priorité la plus haute) et la passe au composant client
 * sous forme de primitives. Renvoie null si aucune campagne active.
 *
 * Le gate de date est donc 100 % serveur — le bundle client ne contient
 * ni la liste des campagnes ni la logique de sélection.
 *
 * Les pages sont en ISR : l'apparition/disparition d'une campagne suit la
 * revalidation de chaque page. ExpiresAfter complète côté navigateur pour
 * qu'une campagne terminée ne s'affiche jamais depuis une page restée en
 * cache.
 */
export function PromoBanner() {
    const campaign = getActiveCampaign();
    if (!campaign) return null;

    return (
        <ExpiresAfter endDate={campaign.endDate}>
            <PromoBannerClient
                // key = id : un changement de campagne remonte le composant et
                // réinitialise l'état "dismissed" (sinon une bannière fermée
                // resterait masquée quand une nouvelle campagne démarre).
                key={campaign.id}
                emoji={campaign.emoji}
                title={campaign.title}
                body={campaign.body}
                variant={campaign.variant}
                highlight={campaign.highlight}
                cta={campaign.cta}
            />
        </ExpiresAfter>
    );
}
