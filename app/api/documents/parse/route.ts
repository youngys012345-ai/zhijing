import { DocumentParseError, parseSourceDocument } from "../../../lib/document-parser.ts";
import { guardDemoRequest } from "../../../lib/demo-auth.ts";

export async function POST(request: Request) {
  const accessError = await guardDemoRequest(request);
  if (accessError) return accessError;
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "上传内容不是有效的文件表单。", code: "DOCUMENT_REQUEST_INVALID" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "请选择要解析的文件。", code: "DOCUMENT_FILE_MISSING" }, { status: 400 });
  }

  try {
    const parsed = await parseSourceDocument(file);
    return Response.json(parsed, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof DocumentParseError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: { "cache-control": "no-store" } });
    }
    return Response.json({ error: "文档解析失败，请稍后重试。", code: "DOCUMENT_PARSE_FAILED" }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
