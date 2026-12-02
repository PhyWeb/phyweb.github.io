const { FusesPlugin } = require('@electron-forge/plugin-fuses');
const { FuseV1Options, FuseVersion } = require('@electron/fuses');

const isCI = process.env.CI === 'true';

module.exports = {
  packagerConfig: {
    prune: true,
    asar: true,
    ignore: [
      /^\/portable(\/|$)/,
      /^\/devCert\.pfx$/,
      /\.pfx$/i,
      /^\/tests(\/|$)/,
      /^\/test(\/|$)/,
      /^\/scratch(\/|$)/,
      /^\/scripts(\/|$)/,
      /^\/\.github(\/|$)/,
      /^\/\.vscode(\/|$)/,
      /^\/\.git(\/|$)/,
      /^\/AGENTS\.md$/,
      /^\/AUDIT_PORTAIL\.md$/,
      /^\/TODO\.md$/,
      /^\/buglist\.md$/,
      /^\/generate-appx-assets\.js$/,
      /^\/404\.html$/,
      /^\/CNAME$/,
      /^\/appxmanifest\.xml$/,
      /^\/forge\.config\.js$/,
    ],
    icon: './assets/icons/phyweb'
  },

  rebuildConfig: {},

  makers: [
    {
      name: '@rabbitholesyndrome/electron-forge-maker-portable',
      config: {
        artifactName: 'phyweb.exe',
        icon: './assets/icons/phyweb.png',
        compression: 'normal',
        nsis: {
          installerIcon: './assets/icons/phyweb.png',
          installerHeaderIcon: './assets/icons/phyweb.png',
          useZip: true
        }
      },
    },

    {
      name: '@electron-forge/maker-appx',
      config: {
        identityName: 'PhyWeb.PhyWeb',
        publisher: 'CN=2A272021-41C4-4363-BC75-191E2B3B681C',
        publisherDisplayName: 'PhyWeb',
        languages: ['fr-FR'],
        assets: './assets/appx',
        manifest: './appxmanifest.xml',
        makePri: true,
        // Ajout des paramètres silencieux pour le serveur CI :
        devCert: 'devCert.pfx',
        certPass: 'password123',
        windowsKit: process.env.WINDOWS_KITS_PATH
      }
    },

    // Flatpak sécurisé (runtime corrigé)
    ...(
      isCI
        ? [
            {
              name: '@electron-forge/maker-flatpak',
              config: {
                options: {
                  id: 'io.github.phyweb',
                  productName: 'PhyWeb',
                  icon: './assets/icons/phyweb.png',
                  categories: ['Education', 'Science'],
                  runtimeVersion: '24.08',
                  base: 'org.electronjs.Electron2.BaseApp',
                  baseVersion: '24.08',
                  modules: [
                    {
                      name: 'zypak',
                      sources: [
                        {
                          type: 'git',
                          url: 'https://github.com/refi64/zypak',
                          tag: 'v2024.01.17'
                        }
                      ]
                    }
                  ]
                }
              }
            }
          ]
        : []
    )
  ],

  plugins: [
    {
      name: '@electron-forge/plugin-auto-unpack-natives',
      config: {},
    },

    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};