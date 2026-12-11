const fs = require('fs');
const path = require('path');
const PortableMaker = require('@rabbitholesyndrome/electron-forge-maker-portable').default;

const makerDir = path.dirname(require.resolve('@rabbitholesyndrome/electron-forge-maker-portable'));
const nsisTargetPath = require.resolve('app-builder-lib/out/targets/nsis/NsisTarget', { paths: [makerDir] });
const { NsisTarget } = require(nsisTargetPath);

const CUSTOM_PORTABLE_NSI = path.resolve(__dirname, 'portable.nsi');

class CustomPortableMaker extends PortableMaker {
  async make(options) {
    const originalComputeFinalScript = NsisTarget.prototype.computeFinalScript;

    NsisTarget.prototype.computeFinalScript = async function (originalScript, isInstaller, archs) {
      const scriptToUse = this.isPortable
        ? fs.readFileSync(CUSTOM_PORTABLE_NSI, 'utf8')
        : originalScript;
      return originalComputeFinalScript.call(this, scriptToUse, isInstaller, archs);
    };

    try {
      return await super.make(options);
    } finally {
      NsisTarget.prototype.computeFinalScript = originalComputeFinalScript;
    }
  }
}

module.exports = CustomPortableMaker;
module.exports.default = CustomPortableMaker;
