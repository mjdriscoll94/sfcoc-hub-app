const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Shared files outside mobile resolve their native dependencies from this app.
config.resolver.nodeModulesPaths = [
  ...config.resolver.nodeModulesPaths,
  path.resolve(__dirname, 'node_modules'),
];
config.watchFolders = [
  ...config.watchFolders,
  path.resolve(__dirname, '../src/lib/auth'),
  path.resolve(__dirname, '../src/lib/calendar'),
  path.resolve(__dirname, '../src/lib/leadership'),
  path.resolve(__dirname, '../src/lib/staff'),
  path.resolve(__dirname, '../src/lib/utils'),
  path.resolve(__dirname, '../src/types'),
  path.resolve(__dirname, '../public/images'),
];

module.exports = config;
