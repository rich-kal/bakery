#!/usr/bin/env bash
#
# Přesune issue (nebo PR) na boardu „Pekárna MVP“ do daného sloupce.
# Když na boardu ještě není, přidá ho.
#
# Použití: scripts/board-status.sh <číslo issue> <Backlog|Ready|In progress|Review|Done>
# Potřebuje gh s oprávněním `project` (gh auth refresh -s project).

set -euo pipefail

OWNER="rich-kal"
REPO="rich-kal/bakery"
PROJECT_TITLE="Pekárna MVP"

[ $# -eq 2 ] || { echo "Použití: $0 <číslo issue> <stav>" >&2; exit 1; }
number="$1"
status="$2"

project=$(gh project list --owner "$OWNER" --format json \
  --jq ".projects[] | select(.title == \"$PROJECT_TITLE\") | .number")
[ -n "$project" ] || { echo "Board „$PROJECT_TITLE“ nenalezen." >&2; exit 1; }

project_id=$(gh project view "$project" --owner "$OWNER" --format json --jq .id)
# Endpoint issues vrací i PR, takže skript funguje pro obojí.
url=$(gh api "repos/$REPO/issues/$number" --jq .html_url)

# item-add je idempotentní: když položka existuje, vrátí její ID.
item_id=$(gh project item-add "$project" --owner "$OWNER" --url "$url" --format json --jq .id)

field=$(gh project field-list "$project" --owner "$OWNER" --format json \
  --jq '.fields[] | select(.name == "Status")')
field_id=$(jq -r .id <<<"$field")
option_id=$(jq -r --arg s "$status" '.options[] | select(.name == $s) | .id' <<<"$field")
[ -n "$option_id" ] || { echo "Neznámý stav „$status“. Povolené: $(jq -r '[.options[].name] | join(", ")' <<<"$field")" >&2; exit 1; }

gh project item-edit --id "$item_id" --project-id "$project_id" \
  --field-id "$field_id" --single-select-option-id "$option_id" >/dev/null

echo "#$number → $status"
