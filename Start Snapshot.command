#!/bin/zsh
cd -- "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
exec env -i PATH="$PATH" HOME="$HOME" node scripts/snapshot.cjs start "$@"
