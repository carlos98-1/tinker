#!/bin/bash
# Makes a pretend newer release in $1 from docs/desktop, for update.cjs on a real Mac.
set -euo pipefail
cp -R docs/desktop "$1"; cd "$1"; mkdir x; tar -xzf tinker-app.tar.gz -C x
was=$(sed -n 's/.*"version": "\(.*\)".*/\1/p' x/package.json)
old=$(shasum -a 256 tinker-app.tar.gz | cut -d' ' -f1)
sed -i.bak "s/\"version\": \"$was\"/\"version\": \"9.9.9\"/" x/package.json; rm x/package.json.bak
tar -czf tinker-app.tar.gz -C x .; rm -rf x
new=$(shasum -a 256 tinker-app.tar.gz | cut -d' ' -f1)
sed -i.bak "s/$old/$new/; s/CFBundleShortVersionString $was/CFBundleShortVersionString 9.9.9/; s/CFBundleVersion $was/CFBundleVersion 9.9.9/" install.sh; rm install.sh.bak
printf '{"version":"9.9.9","news":["A test"],"installer":"%s"}\n' "$(shasum -a 256 install.sh | cut -d' ' -f1)" > version.json
