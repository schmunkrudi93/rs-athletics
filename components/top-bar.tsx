'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { logout } from '@/lib/auth-client';

/** Abmelden (Server-Session beenden) und zurück zum Login. */
function useLogout() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function onLogout() {
    setBusy(true);
    try {
      await logout();
    } finally {
      // Immer zum Login zurück – auch wenn das Abmelden selbst scheitert.
      router.replace('/');
    }
  }
  return { busy, onLogout };
}

/** Kopfzeile mit Logo und kleinen Symbol-Knöpfen (z. B. Glocke, Tempo-Timer).
 *  „Abmelden" sitzt bewusst NICHT hier, sondern unten auf der Seite
 *  (<LogoutFooter />) – so passt das volle Logo auch aufs Handy. */
export function TopBar({
  children,
  showTempoLink = true,
}: {
  children?: React.ReactNode;
  /** Link zum Tempo-Timer (auf der Timer-Seite selbst ausgeblendet). */
  showTempoLink?: boolean;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-background/85 pt-safe backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
        <Logo variant="horizontal" height={22} />
        <div className="flex shrink-0 items-center gap-2">
          {children}
          {showTempoLink && (
            <Link
              href="/tempo"
              aria-label="Tempo-Timer"
              title="Tempo-Timer"
              className="grid h-9 w-9 place-items-center rounded-xl border border-line bg-surface text-foreground transition hover:border-accent/50"
            >
              {/* Stoppuhr-Symbol statt Text: hält die Leiste auch mit Glocke schmal. */}
              <svg
                viewBox="0 0 16 16"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="8" cy="9" r="5" />
                <path d="M8 9V6.5M6.5 1.5h3M12 4.5l1-1" />
              </svg>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

/** „Abmelden" am Seitenende (statt in der Kopfzeile). */
export function LogoutFooter() {
  const { busy, onLogout } = useLogout();
  return (
    <footer className="mx-auto mt-10 flex max-w-3xl justify-center border-t border-line px-4 pb-safe pt-6">
      <Button variant="ghost" size="sm" onClick={onLogout} disabled={busy}>
        {busy ? 'Abmelden …' : 'Abmelden'}
      </Button>
    </footer>
  );
}
