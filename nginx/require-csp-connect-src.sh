#!/bin/sh
# Runs before nginx renders its templates (docker-entrypoint.d, in order).
# CSP_CONNECT_SRC has no default: an image that guessed it would either block
# the app's own server or allow more than it should.
set -eu

if [ -z "$(printf '%s' "${CSP_CONNECT_SRC:-}" | tr -d ' ')" ]; then
    echo "error: CSP_CONNECT_SRC is not set." >&2
    echo "Set it to the origins the app talks to: your wealth-service and your" >&2
    echo "identity provider, separated by spaces, for example" >&2
    echo "  -e CSP_CONNECT_SRC=\"https://wealth.example.com https://id.example.com\"" >&2
    exit 1
fi

# The value goes inside a quoted nginx string and a CSP directive. Only the
# characters of origins and spaces are allowed, so nothing in it can end
# either (no quotes, semicolons, commas, newlines or $).
case "$CSP_CONNECT_SRC" in
    *[!-A-Za-z0-9.:/*_\ ]*)
        echo "error: CSP_CONNECT_SRC may only hold origins separated by spaces," >&2
        echo "for example \"https://wealth.example.com https://id.example.com\"." >&2
        exit 1
        ;;
esac
