const path = require('path');

/**
 * `~/x` → `web/app/x` (el dominio de Klima). `~~/x` (el servidor) nunca se resuelve desde la app nativa.
 * @param {string} projectRoot
 * @returns {(context, moduleName: string, platform: string | null) => unknown}
 */
function createWebResolver(projectRoot) {
  const webApp = path.join(projectRoot, 'web', 'app');

  return (context, moduleName, platform) => {
    if (moduleName.startsWith('~~/')) {
      throw new Error(
        `"${moduleName}" es del servidor de Klima y no se importa desde la app nativa.`,
      );
    }
    if (moduleName.startsWith('~/')) {
      return context.resolveRequest(
        context,
        path.join(webApp, moduleName.slice(2)),
        platform,
      );
    }
    return context.resolveRequest(context, moduleName, platform);
  };
}

module.exports = { createWebResolver };
