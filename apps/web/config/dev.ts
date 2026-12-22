import path from "node:path";
import type { UserConfigExport } from "@tarojs/cli";

export default function createDevConfig(mockMode: boolean): UserConfigExport<"webpack5"> {
  const port = Number(process.env.PERFECTLY_WEB_PORT || (mockMode ? 10087 : 10086));
  const mode = mockMode ? "mock" : "real";

  return {
    logger: {
      quiet: false,
      stats: true,
    },
    compiler: {
      type: "webpack5",
      prebundle: {
        cacheDir: path.resolve("node_modules/.taro", `h5-${mode}-${port}`),
      },
    },
    h5: {
      devServer: {
        host: process.env.PERFECTLY_WEB_HOST || (mockMode ? "0.0.0.0" : "127.0.0.1"),
        port,
        allowedHosts: "all",
        client: {
          overlay: {
            // The browser retries these notifications on the next frame.
            runtimeErrors: (error) => error.message !== "ResizeObserver loop completed with undelivered notifications.",
          },
        },
        proxy: mockMode ? {} : {
          "/api/v1": {
            target: "http://127.0.0.1:3000",
            changeOrigin: true,
          },
          // Webpack handles hot reload at /ws.
          "/ws/communities/": {
            target: "http://127.0.0.1:3000",
            ws: true,
          },
        },
      },
    },
  };
}
