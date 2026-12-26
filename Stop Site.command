#!/bin/zsh
# Stop only the site instance started from this project.
russia_project_directory=${0:A:h}
cd -- "$russia_project_directory" || exit 1
russia_node=$(command -v node 2>/dev/null || true)
if [[ -z "$russia_node" && -x /opt/homebrew/bin/node ]]; then
  russia_node=/opt/homebrew/bin/node
elif [[ -z "$russia_node" && -x /usr/local/bin/node ]]; then
  russia_node=/usr/local/bin/node
fi
if [[ -z "$russia_node" ]]; then
  print 'Node.js is required to stop the managed website instance.'
  read -r 'russia_answer?Press Return to close this window. '
  exit 1
fi
"$russia_node" scripts/stop.cjs
russia_exit_code=$?
if (( russia_exit_code != 0 )); then
  read -r 'russia_answer?Press Return to close this window. '
fi
exit "$russia_exit_code"
