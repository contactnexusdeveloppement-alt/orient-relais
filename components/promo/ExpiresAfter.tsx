"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { todayInParis } from "./paris-date";

const subscribe = () => () => {};

/**
 * Masque son contenu une fois la date de fin dépassée (heure de Paris).
 *
 * Filet de sécurité côté navigateur : le gate de date des campagnes est
 * serveur, mais une page servie depuis le cache (ISR) peut encore contenir
 * une annonce terminée tant que personne ne l'a revisitée. Avec ce garde,
 * une annonce datée ne s'affiche jamais après sa fin, même sur une page
 * restée en cache.
 */
export function ExpiresAfter({ endDate, children }: { endDate: string; children: ReactNode }) {
    const expired = useSyncExternalStore(
        subscribe,
        () => todayInParis() > endDate,
        // Rendu serveur et hydratation : le serveur a déjà décidé d'afficher.
        () => false,
    );
    return expired ? null : <>{children}</>;
}
