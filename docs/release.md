# Release

1. Run the local gate.

   ```sh
   npm test
   npm run smoke
   npm run pack:release
   ```

2. Publish a tag.

   ```sh
   git tag v0.1.0
   git push origin v0.1.0
   ```

3. Install from the release tarball.

   ```sh
   curl -fsSL https://raw.githubusercontent.com/flyingsquirrel0419/oh-my-cli/main/install.sh | sh
   ```

   To pin a version and verify the checksum explicitly:

   ```sh
   export OH_MY_CLI_REPOSITORY="flyingsquirrel0419/oh-my-cli"
   export OH_MY_CLI_VERSION="0.1.0"
   export OH_MY_CLI_INSTALL_URL="https://raw.githubusercontent.com/$OH_MY_CLI_REPOSITORY/main/install.sh"
   export OH_MY_CLI_TARBALL_URL="https://github.com/$OH_MY_CLI_REPOSITORY/releases/download/v$OH_MY_CLI_VERSION/oh-my-cli-$OH_MY_CLI_VERSION.tar.gz"
   export OH_MY_CLI_SHA256="$(curl -fsSL "$OH_MY_CLI_TARBALL_URL.sha256" | awk '{print $1}')"
   curl -fsSL "$OH_MY_CLI_INSTALL_URL" | OH_MY_CLI_REPO_URL="$OH_MY_CLI_TARBALL_URL" OH_MY_CLI_SHA256="$OH_MY_CLI_SHA256" sh
   ```
