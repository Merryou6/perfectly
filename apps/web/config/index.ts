import path from "node:path";
import { config as loadEnv } from "dotenv";
import { defineConfig, type UserConfigExport } from "@tarojs/cli";
import TsconfigPathsPlugin from "tsconfig-paths-webpack-plugin";
import createDevConfig from "./dev";
import prodConfig from "./prod";

loadEnv({ path: path.resolve(process.cwd(), "../../.env") });

export default defineConfig<"webpack5">(async (merge) => {
  const mockMode = process.env.NODE_ENV === "development" && process.env.TARO_APP_DATA_MODE === "mock";
  const baseConfig: UserConfigExport<"webpack5"> = {
    projectName: "perfectly",
    date: "2026-11-24",
    designWidth: 750,
    deviceRatio: {
      640: 2.34 / 2,
      750: 1,
      375: 2,
      828: 1.81 / 2,
    },
    sourceRoot: "src",
    outputRoot: mockMode ? ".local/mock-h5" : "dist",
    defineConstants: {
      __MOCK_MODE__: JSON.stringify(mockMode),
      __API_BASE__: JSON.stringify(
        process.env.TARO_APP_API_BASE || "/api/v1",
      ),
    },
    framework: "react",
    compiler: {
      type: "webpack5",
      // Build lucide icons through Webpack. Taro's prebundle treats the Infinity icon as the global.
      prebundle: { exclude: ["lucide-react"] },
    },
    cache: { enable: false },
    h5: {
      publicPath: "/",
      staticDirectory: "static",
      output: {
        filename: "js/[name].[hash:8].js",
        chunkFilename: "js/[name].[chunkhash:8].js",
      },
      miniCssExtractPluginOption: {
        ignoreOrder: true,
        filename: "css/[name].[hash].css",
        chunkFilename: "css/[name].[chunkhash].css",
      },
      postcss: {
        autoprefixer: { enable: true, config: {} },
        pxtransform: {
          enable: false,
          config: {},
        },
        // Pages render native HTML elements; keep element selectors such as
        // `label` or `input` instead of rewriting them to `taro-*-core`.
        htmltransform: {
          enable: false,
        },
        cssModules: {
          enable: false,
          config: {
            namingPattern: "module",
            generateScopedName: "[name]__[local]___[hash:base64:5]",
          },
        },
      },
      webpackChain(chain) {
        chain.resolve.plugin("tsconfig-paths").use(TsconfigPathsPlugin);
        // Worklets load as standalone modules in the audio rendering thread.
        chain.module.rule("script").exclude.add(/\.worklet\.js$/);
      },
    },
  };

  if (process.env.NODE_ENV === "development") {
    return merge({}, baseConfig, createDevConfig(mockMode));
  }
  return merge({}, baseConfig, prodConfig);
});
