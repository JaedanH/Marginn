/** Lets Node tests typecheck Edge modules that read Deno.env. Not a runtime. */
declare namespace Deno {
  namespace env {
    function get(name: string): string | undefined;
  }
}
