#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
case "${1-}" in
	preview) exec quarto preview docs --profile html ;;
	html) exec quarto render docs --profile html --to html ;;
	pdf)
		for book in i ii iii; do quarto render docs --profile "book-$book" --to pdf; done
		mkdir -p docs/pdf
		cp docs/_book-i/*.pdf docs/_book-ii/*.pdf docs/_book-iii/*.pdf docs/pdf/
		;;
	build)
		"$BASH" "${BASH_SOURCE[0]}" pdf
		"$BASH" "${BASH_SOURCE[0]}" html
		node -e "const fs = require('node:fs'); fs.rmSync('dist/manual', { recursive: true, force: true }); fs.cpSync('docs/_html', 'dist/manual', { recursive: true });"
		;;
	*)
		echo 'Usage: npm run manual -- <preview|html|pdf|build>' >&2
		exit 2
		;;
esac
