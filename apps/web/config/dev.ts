import type { UserConfigExport } from "@tarojs/cli";

export default {
  logger: {
    quiet: false,
    stats: true,
  },
  h5: {
    devServer: {
      host: "0.0.0.0",
      port: Number(process.env.PERFECTLY_WEB_PORT || 10086),
      allowedHosts: "all",
      proxy: process.env.TARO_APP_DATA_MODE === "mock" ? {} : {
        "/api/v1": {
          target: "http://127.0.0.1:3000",
          changeOrigin: true,
        },
        "/ws": {
          target: "http://127.0.0.1:3000",
          ws: true,
        },
      },
    },
  },
} satisfies UserConfigExport<"webpack5">;
