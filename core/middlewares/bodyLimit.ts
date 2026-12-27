import { type Context, Status } from "oak";

// Uploads go straight to the storage. The largest bodies are imports and base64
// photos, which stay far below this.
const MaxBodyBytes = 25 * 1024 * 1024;

export const bodyLimit =
  () => async (ctx: Context, next: () => Promise<unknown>) => {
    const { headers, body } = ctx.request;
    const declared = headers.get("content-length");

    if (Number(declared ?? 0) > MaxBodyBytes) {
      ctx.throw(Status.RequestEntityTooLarge);
    }

    // Without a declared size the bytes are counted while they are read. A
    // chunked body is as long as its chunks, whatever size it also declares.
    if (
      (declared === null || headers.has("transfer-encoding")) && body.stream
    ) {
      const chunks: Uint8Array[] = [];
      let size = 0;

      for await (const chunk of body.stream) {
        size += chunk.byteLength;

        if (size > MaxBodyBytes) ctx.throw(Status.RequestEntityTooLarge);

        chunks.push(chunk);
      }

      const type = headers.get("content-type") ?? "";
      const blob = new Blob(chunks as BlobPart[], { type });

      // The stream is used up: every reader gets the bytes kept here. json()
      // and form() read through text().
      body.text = () => blob.text();
      body.blob = () => Promise.resolve(blob);
      body.arrayBuffer = () => blob.arrayBuffer();
      body.formData = () =>
        new Response(blob, { headers: { "content-type": type } }).formData();
    }

    await next();
  };
