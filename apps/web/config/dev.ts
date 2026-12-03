import type { UserConfigExport } from "@tarojs/cli";

export default {
  logger: {
    quiet: false,
    stats: true,
  },
  h5: {
    devServer: {
      host: "0.0.0.0",
      port: 10086,
      allowedHosts: "all",
      proxy: {
        "/api/v1": {
          target: "http://127.0.0.1:3000",
          changeOrigin: true,
        },
      },
    },
  },
} satisfies UserConfigExport<"webpack5">;
