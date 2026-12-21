#!/usr/bin/env bash
# Prints a hash of the content of the working tree (tracked, modified and untracked files).
# Equal fingerprints = the code has not changed since it was last verified.
# The commit id is deliberately not part of it: committing verified code must keep it verified.
# Harness state files are excluded, so updating progress or features does not invalidate a verification.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
cd "$ROOT"
# A throwaway copy of the index, so the real staging area stays untouched.
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
index="$(git rev-parse --git-path index)"
export GIT_INDEX_FILE="$tmp/index"
if [ -f "$index" ]; then cp "$index" "$GIT_INDEX_FILE"; fi
git add -A
git rm -r -q --cached --ignore-unmatch -- harness/progress.md harness/features.json .harness
git write-tree | cut -c1-16
