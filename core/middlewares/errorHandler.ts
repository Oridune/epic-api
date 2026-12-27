// deno-lint-ignore-file no-explicit-any
import { Context, isHttpError, Status } from "oak";
import { ValidationException } from "validator";
import {
  Env,
  EnvType,
  RawResponse,
  respondWith,
  Response,
} from "@Core/common/mod.ts";
import { inspect } from "node:util";

// What the database and the runtime say names collections, indexes and hosts.
// The app looks for the words of a duplicate, so those stay.
const publicMessage = (error: any): string => {
  // The database stopped a query at its time limit.
  if (/^Mongo/.test(String(error?.name)) && error.code === 50) {
    return "This took too long! Please narrow your search or filters.";
  }

  if (
    !Env.is(EnvType.PRODUCTION) ||
    !/^(Mongo|TypeError$|RangeError$|ReferenceError$)/.test(
      String(error?.name),
    )
  ) return error.message;

  console.error(error);

  return error.code === 11000
    ? "E11000 duplicate key error collection"
    : "Something went wrong! Please try again.";
};

export const errorHandler = () =>
async (
  ctx: Context<Record<string, any>, Record<string, any>>,
  next: () => Promise<unknown>,
) => {
  try {
    await next();
  } catch (err) {
    const error: any = err;

    if (error instanceof Response || error instanceof RawResponse) {
      await respondWith(ctx, error);
    } else {
      const StatusCode = isHttpError(error)
        ? error.status
        : error instanceof ValidationException
        ? Status.BadRequest
        : Status.InternalServerError;

      const ResponseObject = Response.statusCode(StatusCode).messages(
        error.issues ?? [{ message: publicMessage(error) }],
      );

      if (!Env.is(EnvType.PRODUCTION) && StatusCode > 499) {
        if (error.stack !== undefined) ResponseObject.errorStack(error.stack);

        if (error.cause !== undefined) {
          ResponseObject.metadata({ cause: error.cause });
        }
      }

      Object.entries<string>(error).forEach(
        ([key, value]) =>
          /^x-.*/i.test(key) && ResponseObject.header(key, value),
      );

      await respondWith(ctx, ResponseObject, error);
    }

    if (!Env.is(EnvType.PRODUCTION)) {
      console.error(
        `${ctx.request.method.toUpperCase()}: ${ctx.request.url.pathname}`,
        inspect(error, {
          depth: 3,
          maxArrayLength: 100,
          breakLength: 120,
          colors: true,
        }),
      );

      if (error.cause !== undefined) {
        console.info("Error Cause:", error.cause);
      }
    }
  }
};
