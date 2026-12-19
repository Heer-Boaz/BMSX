#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
carts="${1:?Select the cart project folders to publish, comma-separated}"
pages="${BMSX_PAGES_DIR:-$HOME/heer-boaz.github.io}"
git -C "$pages" rev-parse --show-toplevel
mkdir -p .bmsx/hosting
exec 9>.bmsx/hosting/production.lock
flock -n -E 1 9 || { echo 'A production deployment is already running.' >&2; exit 1; }
app=(--name boaz-bmsx --resource-group rg-bmsx-web-free)
hosting="$PWD/.bmsx/hosting"
receipt="$hosting/boaz-bmsx.production.sha256"
production_version() {
    local state
    state=$(az staticwebapp environment show "${app[@]}" --environment-name default --query '[status,lastUpdatedOn]' -o tsv) || return 1
    if [[ "$state" != Ready$'\n'* ]]; then
        echo "Azure production is not ready: $state" >&2
        return 1
    fi
    echo "${state#*$'\n'}"
}

# Hash relative paths and bytes, not timestamps or the staging directory.
site_digest() {
    (cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum)
}

before=$(production_version)
previous="$hosting/production-$before"
if [[ ! -d "$previous" || ! -f "$receipt" || "$(<"$receipt")" != "$before $(site_digest "$previous")" ]]; then
    echo "Missing or out-of-date production snapshot: $previous. Restore it before publishing." >&2
    exit 1
fi

npm run build:product -- --target browser-player
npm run build:bios
release=$(mktemp -d "$PWD/.bmsx/hosting/release-XXXXXXXX")
trap 'rm -rf -- "$release"' EXIT
node --import tsx scripts/products/azure_release.ts "$release/azure" "$pages" "$previous" "$carts"
# StaticSitesClient must run outside the uploaded directory.
cd "$release"

digest=$(site_digest azure)
if [[ "$(<"$receipt")" == "$before $digest" ]]; then
    echo 'Azure production: unchanged'
    exit 0
fi

if [[ "$(production_version)" != "$before" ]]; then
    echo 'Production changed during the build. Upload cancelled.' >&2
    exit 1
fi
token=$(az staticwebapp secrets list "${app[@]}" --query properties.apiKey -o tsv)
log="$release/swa.log"
SWA_CLI_DEPLOYMENT_TOKEN="${token:?Missing Azure deployment token}" \
    npx --yes @azure/static-web-apps-cli@2.0.10 deploy "$release/azure" --swa-config-location "$release/azure" --env production 2>&1 | tee "$log"
# SWA CLI 2.0.10 can exit zero even when StaticSitesClient fails.
grep -Fq 'Project deployed to https://yellow-bush-029c8b803.2.azurestaticapps.net' "$log"
after=$(production_version)
if [[ "$before" == "$after" ]]; then
    echo "Azure has not confirmed a new production version; receipt not updated." >&2
    exit 1
fi
mv -T azure "$hosting/production-$after"
echo "$after $digest" > site.sha256
mv site.sha256 "$receipt"
rm -rf -- "$previous"
