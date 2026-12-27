import { Application } from "oak";
import { bodyLimit } from "@Core/middlewares/bodyLimit.ts";

const check = (ok: boolean, message: string) => {
  if (!ok) throw new Error(message);
};

const app = new Application({ logErrors: false });
app.use(bodyLimit());
app.use(async (ctx) => {
  const { body } = ctx.request;
  const { pathname } = ctx.request.url;

  if (pathname === "/form") {
    const file = (await body.formData()).get("file") as File;
    ctx.response.body = new Uint8Array(await file.arrayBuffer());
  } else if (pathname === "/raw") {
    ctx.response.body = new Uint8Array(await body.arrayBuffer());
  } else ctx.response.body = await body.json();
});

// Streamed: no content-length, so the middleware reads the body itself.
const send = async (path: string, body: BodyInit, headers?: HeadersInit) => {
  const Source = new Request("http://localhost" + path, {
    method: "POST",
    body,
    headers,
  });

  return (await app.handle(
    new Request(Source.url, {
      method: "POST",
      headers: Source.headers,
      body: Source.body,
    }),
  ))!;
};

const Bytes = new Uint8Array([0, 255, 128, 10, 200]);

Deno.test("streamed bodies: json, bytes and files arrive unchanged", async () => {
  const Json = await send("/json", '{"a":1}', {
    "content-type": "application/json",
  });
  check((await Json.json() as { a: number }).a === 1, "json");

  const Raw = new Uint8Array(await (await send("/raw", Bytes)).arrayBuffer());
  check(String(Raw) === String(Bytes), "raw");

  const Form = new FormData();
  Form.set("file", new Blob([Bytes]), "x.bin");
  const File = new Uint8Array(await (await send("/form", Form)).arrayBuffer());
  check(String(File) === String(Bytes), "form");
});

Deno.test("bodies over the limit are refused, declared or not", async () => {
  const Big = new Uint8Array(25 * 1024 * 1024 + 1);
  check((await send("/raw", Big)).status === 413, "streamed");
  check(
    (await send("/raw", "x", { "content-length": String(Big.length) }))
      .status === 413,
    "declared",
  );
});
