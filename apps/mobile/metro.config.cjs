// The app imports packages/shared, which is outside this folder, so Metro has
// to be told the workspace exists.
const path = require('node:path');

const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
// Both, in this order: pnpm puts a package's own dependencies in its local
// node_modules and the rest at the root. Hierarchical lookup stays on, since
// pnpm's symlinked layout needs it for transitive dependencies.
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

module.exports = config;
