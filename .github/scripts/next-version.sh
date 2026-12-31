#!/usr/bin/env bash
# Works out the version the release workflow publishes.
#
#   next-version.sh <patch|minor|major> [all tags] [tags on HEAD]
#
# Without the two tag lists it asks git (git tag -l, git tag --points-at HEAD); the lists are for testing.
# Only plain vX.Y.Z tags count: prereleases (v1.2.0-rc.1) and other names are ignored.
#   - HEAD already carries a vX.Y.Z tag: reuse it (re-running a failed run publishes the same version).
#   - no vX.Y.Z tag at all: v0.1.0.
#   - otherwise: the highest vX.Y.Z by semver, bumped.
# Prints key=value lines, ready for $GITHUB_OUTPUT:
#   version=vX.Y.Z     the version to publish
#   previous=vX.Y.Z    the highest version below it, empty when there is none (release notes start there)
#   existing=true      HEAD already had the tag (false when the tag is new)
set -euo pipefail

bump="${1:-patch}"
case "$bump" in
  patch | minor | major) ;;
  *) echo "next-version.sh: bump must be patch, minor or major, not '$bump'" >&2; exit 2 ;;
esac
if [ $# -ge 2 ]; then all_tags="$2"; else all_tags="$(git tag -l)"; fi
if [ $# -ge 3 ]; then head_tags="$3"; else head_tags="$(git tag --points-at HEAD)"; fi

# The vX.Y.Z tags of a whitespace-separated list, as X.Y.Z, sorted by semver, lowest first.
versions() {
  printf '%s\n' $1 | { grep -E '^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' || true; } \
    | sed 's/^v//' | sort -t. -k1,1n -k2,2n -k3,3n -u
}

reused="$(versions "$head_tags" | tail -n1)"
if [ -n "$reused" ]; then
  version="$reused"
  existing=true
  # the highest version below the reused one
  previous="$(versions "$all_tags $head_tags" | awk -v v="$reused" '$0 == v { print prev; exit } { prev = $0 }')"
else
  existing=false
  previous="$(versions "$all_tags" | tail -n1)"
  if [ -z "$previous" ]; then
    version=0.1.0
  else
    IFS=. read -r major minor patch <<<"$previous"
    case "$bump" in
      major) version="$((major + 1)).0.0" ;;
      minor) version="$major.$((minor + 1)).0" ;;
      patch) version="$major.$minor.$((patch + 1))" ;;
    esac
  fi
fi

echo "version=v$version"
echo "previous=${previous:+v$previous}"
echo "existing=$existing"
