#!/bin/zsh
# Double-click in Finder to start this project's server and open its admin page.
russia_project_directory=${0:A:h}
cd -- "$russia_project_directory" || exit 1
russia_node=$(command -v node 2>/dev/null || true)
if [[ -z "$russia_node" && -x /opt/homebrew/bin/node ]]; then
  russia_node=/opt/homebrew/bin/node
elif [[ -z "$russia_node" && -x /usr/local/bin/node ]]; then
  russia_node=/usr/local/bin/node
fi
if [[ -z "$russia_node" ]]; then
  print 'Node.js 18 or newer is required to start the website.'
  read -r 'russia_answer?Press Return to close this window. '
  exit 1
fi
"$russia_node" scripts/start.cjs
russia_exit_code=$?
if (( russia_exit_code == 0 )); then
  russia_dashboard_url=$("$russia_node" -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const directory = process.env.LAR_DATA_DIRECTORY || path.join(process.cwd(), ".data");
    const instance = JSON.parse(fs.readFileSync(path.join(directory, "server-instance.json"), "utf8"));
    if (!Number.isInteger(instance.port) || instance.port < 1 || instance.port > 65535) process.exit(1);
    process.stdout.write("http://localhost:" + instance.port + "/admin");
  ')
  if [[ -n "$russia_dashboard_url" ]]; then
    open "$russia_dashboard_url"
  else
    print 'The website started. Use the administrator URL printed above.'
  fi
else
  print '\nThe server did not start. The error above explains why.'
  read -r 'russia_answer?Press Return to close this window. '
fi
exit "$russia_exit_code"
