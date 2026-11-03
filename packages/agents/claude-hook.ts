import { request } from "node:http";

if (require.main === module) {
  let input = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (text) => {
    input += text;
    if (input.length > 1024 * 1024) process.exit(1);
  });
  process.stdin.on("end", () => {
    const post = request(
      process.argv[2],
      { method: "POST", timeout: 3000 },
      (response) => {
        let reply = "";
        response.setEncoding("utf8");
        response.on("data", (text) => (reply += text));
        response.on("end", () => {
          try {
            const context =
              reply && JSON.parse(reply).hookSpecificOutput?.additionalContext;
            if (context) process.stdout.write(context);
          } catch {
            process.exitCode = 1;
          }
        });
      },
    );
    post.on("timeout", () => post.destroy());
    post.on("error", () => {
      process.exitCode = 1;
    });
    post.end(input);
  });
}
