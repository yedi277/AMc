import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'electron-vite';
import { resolve } from 'path';
import AutoImport from 'unplugin-auto-import/vite';
import { NaiveUiResolver } from 'unplugin-vue-components/resolvers';
import Components from 'unplugin-vue-components/vite';
import type { Plugin } from 'vite';
import viteCompression from 'vite-plugin-compression';
import VueDevTools from 'vite-plugin-vue-devtools';

/**
 * 剥离老格式图标字体（remixicon/iconfont 的 eot/ttf/svg/woff）：
 * CSS @font-face 按 src 顺序只下载第一个支持的格式，安卓 WebView(Chrome 79+)
 * 一律取 woff2，其余格式打进 APK 纯属死重（约 4.5MB）。桌面端 Chromium 同理。
 * 同时剥离 /*! 开头的版权/许可横幅注释（打包产物非源码分发，无需保留）。
 */
const stripLegacyFonts = (): Plugin => ({
  name: 'strip-legacy-fonts',
  generateBundle(_options, bundle) {
    for (const name of Object.keys(bundle)) {
      const entry = bundle[name];
      if (
        /\.(eot|ttf|svg|woff)$/.test(name) &&
        (name.includes('remixicon') || name.includes('iconfont'))
      ) {
        delete bundle[name];
        continue;
      }
      // 版权横幅注释剥离（仅 /*! 开头的合法注释块，不影响普通注释与字符串）
      const isTextLike =
        entry.type === 'chunk' ||
        (entry.type === 'asset' && (name.endsWith('.js') || name.endsWith('.css')));
      if (isTextLike) {
        const raw = entry.type === 'chunk' ? entry.code : entry.source;
        const code = typeof raw === 'string' ? raw : new TextDecoder().decode(raw as Uint8Array);
        if (code.includes('/*!')) {
          const stripped = code.replace(/\/\*![\s\S]*?\*\//g, '');
          if (entry.type === 'chunk') {
            entry.code = stripped;
          } else {
            entry.source = stripped;
          }
        }
      }
    }
  }
});

// 专用版内置账号 Cookie（仅 ADDR_ECHO=1 构建注入产物，正常版为空串不进包）
const DEFAULT_ACCOUNT_COOKIE =
  '_ntes_nuid=c889bd706b618295e372d9829fe125e0; WEVNSM=1.0.0; ntes_utid=tid._.zlbCXRac8iNFRhABUAKA2m1%252B5l939hdw._.0; WM_TID=uaG9eqO2a8xBAEVQBQKUinhqo1oys4x2; nts_mail_user=yedi277@163.com:-1:1; __snaker__id=abR9kAgGrpqSPIEM; __remember_me=true; ntes_kaola_ad=1; _iuqxldmzr_=32; _ga=GA1.1.1189990169.1779202007; _ga_EPDQHDTJH5=GS2.1.s1779202006$o1$g0$t1779202011$j55$l0$h0; _ntes_nnid=c889bd706b618295e372d9829fe125e0,1782906453029; _clck=1oxkci3%5E2%5Eg8v%5E0%5E2427; _ga_C6TGHFPQ1H=GS2.1.s1787536740$o1$g1$t1787536859$j48$l0$h0; NMTID=00O1EgbNkOu74WBmErigWK4je9ekboAAAGhNHSqgw; WNMCID=sccjwm.1796103401773.01.0; sDeviceId=YD-VMiiGdjCJVxAFkEABVPVi3g%2F9gozplJ%2B; NTES_PC_IP=%E6%B9%98%E6%BD%AD%7C%E6%B9%96%E5%8D%97; __csrf=0a670d5e4b80c340fe027e75c32e1fa9; WM_NI=Ns1Hx4P3xf61L6baZ0CjYF4ZeSXKYzrHkNJvRI9%2BzBToaRuzaY6UO0UbJqQR5komgGJTBL15akhX4WvRLWOM13sPn7aQ1YftLHwITIwzOoVwBm3rhhgNF6e5ZFwe89BCR2g%3D; WM_NIKE=9ca17ae2e6ffcda170e2e6eeabb152929197a3f04bb3b88ea2d55e869f8f83e259988bfcd6b243f286ad99bc2af0fea7c3b92a8eadffa9fb4094edb887b53b90eaae82d93c81b697a7b752a78d98acdc72b298a5afc97e9297f7ccf94a98b1afb3f872a387fab6ce3c97be8692d45af7b5a18ee64d8a8c8eadb43fa3b5a8b9b75db68e84b8ce47f3edbdb1ed3da38fffbae5809098b9aad743b5a68190d57d82b3fd93eb64a5928ad7e83f9a9ab986bb33829d9ed3e637e2a3; gdxidpyhxdE=5Wvc9zQNX%2BjdYsGwOU3ViNlkc%2BhzEpgX9QAp%5CKMS74wJggjGMxsW90I2zfZOroD%2B1qnyYcO8uR0WpUXEDo2ItPtYWSyh1uxChJBebefyKU%2BZ9%2FWIu6KYqm8saC%2BiKGoUlWwHnE1ZAwEA226DDtnCguOYO98UQ1%5CMO%5C05U%5C%2BDsUW%5Cklht%3A1796485616007; NTES_P_UTID=miBlCcX7RU4s5TlkciGurWWRth3NjRCw|1796484756; P_INFO=yedi277@163.com|1796484756|0|music|11&11|hun&1796347815&mail163#hun&430300#10#0#0|150365&0|mail163|yedi277@163.com; __csrf=e356808434bb56eb5fb68a403db764d4; MUSIC_U=0012CDD52092633719451DEAA7C6C2E10D6F5336716DF03D8C545E7B1A98DFA061DE169F7590E786C644BDE4AC14096FCC4583C74289A76D0C16398547CA543653357AEE2E0CF0C60541EBA7E035D85F92514E8089A8785997E8C174AAAFD0535D09DDD969868B7AC91F7D930116EB1BDBA5135B3D10FAF35F93AE14FC63549A7835BC33C0CFCABE931353AB1DBA6F9AB3D1FBD06C696921A93F09F2FB8AFC197A5D736127DF4A2AFF8ABE96C4D79875D5E78A020EA65ADCDC00C61B7E2DB4F429023226575B9CC28AA177CD4657FF6BA63D870B002C8FE523CB5B0BEB22E40BE4ACC4D26FBAEE5576F914BB0D13EC3E9CA565DB589D4BCA6ED1AD14797FF9C93B0633B573167919FE4BD12C4721AA09B4CA6A11157B17F6ED03AFD6728703800EB013EF4D1A58A8EFA418F9C4CF53AD56BCC7A5ADCDEF2ACEEBEDD9ADC4EE3928B1E4CD05E53844F7C440253EAD0D003D808922BC862B9667F576F7AAA3F45C653741C7E0B3716546D2FEA21FEB37FFE70ECCFE7DF54FDE8ECC08B7012DEDE5AB5D3BF0DF72EF106551BBA951A35B73AB; JSESSIONID-WYYY=%2B1sRGp023rG03sJv0dO58esCd%2BsXW36nR%2FK2SVEr%5C7Nys45vm%2FKf3AVIpQ0ZIbqZHm6%2FnSr25OQkAKFHNpXn5D4%5CM6b7DTc452xiVrz4Dzx7HahTKUp3dV%2FaESw%5C%5Cl7Tq8vkYqMdfgbQ7dNFaIV%2FaAVXAbqdGGOnJ5%5C01PKrfSNaBsrK%3A1796528106698; Hm_lvt_1483fb4774c02a30ffa6f0e2945e9b70=1796103400,1796484713,1796526307; Hm_lpvt_1483fb4774c02a30ffa6f0e2945e9b70=1796526307; HMACCOUNT=309C3C74A4E53148';

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    resolve: {
      alias: {
        '@': resolve('src/renderer'),
        '@renderer': resolve('src/renderer'),
        '@i18n': resolve('src/i18n')
      }
    },
    plugins: [
      vue(),
      // 注: 曾用 plugin-legacy 兼容老内核; 目标设备(海信A5Pro)实测 WebView 为 Chrome 79,
      // 故移除 legacy 双打包, 直接按 chrome79 目标编译(?. 和 ?? 是 Chrome 80 新增, esbuild 会自动降级)
      stripLegacyFonts(),
      viteCompression(),
      VueDevTools(),
      AutoImport({
        imports: [
          'vue',
          {
            'naive-ui': ['useDialog', 'useMessage', 'useNotification', 'useLoadingBar']
          }
        ]
      }),
      Components({
        resolvers: [NaiveUiResolver()]
      })
    ],
    publicDir: resolve('resources'),
    // ADDR_ECHO=1 时构建「专用版」: API 线路地址栏可读(显示当前实际地址); 不设则只写不读(正常版)
    // 专用版额外内置账号 Cookie（登录页预填+自动登录）; 正常版注入空串，Cookie 不进包
    define: {
      __ADDR_ECHO__: JSON.stringify(process.env.ADDR_ECHO === '1'),
      __DEFAULT_COOKIE__: JSON.stringify(
        process.env.ADDR_ECHO === '1' ? DEFAULT_ACCOUNT_COOKIE : ''
      )
    },
    worker: {
      // 经典 iife worker: 老 WebView 兼容（module worker 需 Chrome 80+）
      format: 'iife'
    },
    build: {
      // 目标设备 WebView 为 Chrome 79: 语法按 chrome79 降级(?. / ?? 自动转 ES2019)
      target: 'chrome79',
      rollupOptions: {
        output: {
          // 全部代码打到 entry chunk，避免 Vite 默认按共享依赖拆分时
          // 与 store/index.ts 的 `export *` 形成 chunk 间循环引用，
          // 触发生产构建里的 TDZ（dev 不分包不会暴露此问题）。
          // Electron 桌面端本地加载，无 CDN/首屏体积顾虑，单 chunk 合算。
          manualChunks: () => 'index'
        }
      }
    },
    server: {
      host: '0.0.0.0',
      port: 2389
    }
  }
});
