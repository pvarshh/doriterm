import { join } from "node:path";
const build = await Bun.build({
  entrypoints: [join(import.meta.dir, "team-service.mjs")],
  target: "node",
  format: "esm",
  plugins: [
    {
      name: "inline-history",
      setup(builder) {
        builder.onResolve({ filter: /history\.py\?raw$/ }, () => ({
          path: join(import.meta.dir, "../src/workspace/chat/history.py"),
          namespace: "history",
        }));
        builder.onLoad({ filter: /.*/, namespace: "history" }, async (args) => ({
          contents: await Bun.file(args.path).text(),
          loader: "text",
        }));
      },
    },
  ],
});
if (!build.success) throw new AggregateError(build.logs);
await Bun.write(process.argv[2], build.outputs[0]);
