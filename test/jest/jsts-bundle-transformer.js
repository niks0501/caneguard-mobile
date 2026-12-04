'use strict';

/**
 * Jest transformer for `jsts`.
 *
 * Survey geometry deep-imports individual jsts classes
 * (`jsts/org/locationtech/jts/<namespace>/<Class>.js`). Those ESM sources total
 * ~1.5MB, and transforming them per test worker dominated the cost of every
 * suite that touches survey geometry. The package also ships a prebuilt UMD
 * bundle (`dist/jsts.min.js`) that exposes the same classes as
 * `bundle.<namespace>.<Class>`, so a deep import resolves to that class on the
 * bundle and the ESM sources are never parsed. The bundle itself is already
 * CommonJS-compatible and passes through untouched.
 *
 * Test-only: Metro and the app bundle keep resolving the real deep imports.
 */
const DEEP_IMPORT = /[\\/]node_modules[\\/]jsts[\\/]org[\\/]locationtech[\\/]jts[\\/](.+)\.js$/;

module.exports = {
  process(sourceText, sourcePath) {
    const deep = DEEP_IMPORT.exec(sourcePath);
    if (!deep) {
      // dist/jsts.min.js: UMD bundle, usable as CommonJS as shipped.
      return { code: sourceText };
    }
    const segments = deep[1].split(/[\\/]/);
    const accessors = segments.map((segment) => `[${JSON.stringify(segment)}]`).join('');
    return {
      code:
        `'use strict';\n` +
        `const bundle = require('jsts/dist/jsts.min.js');\n` +
        `const exported = bundle${accessors};\n` +
        `if (exported === undefined) throw new Error(${JSON.stringify(`jsts bundle has no ${deep[1]}`)});\n` +
        `module.exports = exported;\n`,
    };
  },
};
