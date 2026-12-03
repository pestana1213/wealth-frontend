import { isNative } from '@/lib/platform';

// Said when a fetch fails outright: the address, the network, or a browser
// rule. On the web the page may only connect to the origins its Content
// Security Policy allows, which the Docker image takes from CSP_CONNECT_SRC.
export function cannotReach(
  what: string,
  origin: string,
  check: string,
): string {
  const csp = isNative()
    ? ''
    : ` Se a app corre na imagem Docker, confirma também que CSP_CONNECT_SRC inclui ${origin}.`;
  return `Não foi possível contactar ${what}. ${check}${csp}`;
}

// wealth-service must also accept this origin (CORS_ALLOWED_ORIGINS).
export const cannotReachServer = (server: string) =>
  cannotReach(
    server,
    server,
    'Confirma o endereço e que o servidor aceita esta origem (CORS_ALLOWED_ORIGINS).',
  );
