/* pub2json: convert a Microsoft Publisher file into a JSON stream of drawing
 * events (librevenge RVNGDrawingInterface calls), for the pub-editor app.
 * This file is licensed under the Mozilla Public License 2.0. */
#include <cstdio>
#include <cstring>
#include <string>
#include <unordered_map>
#include <librevenge/librevenge.h>
#include <librevenge-stream/librevenge-stream.h>
#include <libmspub/libmspub.h>

using namespace librevenge;

static std::string esc(const char *s)
{
  std::string o = "\"";
  for (const unsigned char *p = (const unsigned char *)s; *p; ++p)
  {
    switch (*p)
    {
    case '"': o += "\\\""; break;
    case '\\': o += "\\\\"; break;
    case '\n': o += "\\n"; break;
    case '\r': o += "\\r"; break;
    case '\t': o += "\\t"; break;
    default:
      if (*p < 0x20) { char b[8]; snprintf(b, sizeof b, "\\u%04x", *p); o += b; }
      else o += (char)*p;
    }
  }
  return o + "\"";
}

static std::string props(const RVNGPropertyList &pl);

/* Large values (embedded pictures as base64) are written once as a
 * {"e":"binary","p":{"id":"bN","data":"..."}} event before the event that
 * first uses them; every use refers to it as "pubbin:bN". Publisher files
 * often repeat the same picture on every page or ticket, which used to make
 * the JSON hundreds of times larger than the file. */
static const size_t BIN_MIN = 4096;
static FILE *g_out = nullptr;
static bool *g_first = nullptr;
static std::unordered_map<std::string, std::string> g_bins;

static std::string binRef(const char *s)
{
  std::string v(s);
  auto it = g_bins.find(v);
  if (it != g_bins.end())
    return "\"pubbin:" + it->second + "\"";
  std::string id = "b" + std::to_string(g_bins.size() + 1);
  fprintf(g_out, "%s\n{\"e\":\"binary\",\"p\":{\"id\":\"%s\",\"data\":%s}}", *g_first ? "[" : ",", id.c_str(), esc(s).c_str());
  *g_first = false;
  g_bins.emplace(std::move(v), id);
  return "\"pubbin:" + id + "\"";
}

static std::string vec(const RVNGPropertyListVector &v)
{
  std::string o = "[";
  for (unsigned long i = 0; i < v.count(); ++i)
  {
    if (i) o += ",";
    o += props(v[i]);
  }
  return o + "]";
}

static std::string props(const RVNGPropertyList &pl)
{
  std::string o = "{";
  bool first = true;
  RVNGPropertyList::Iter i(pl);
  for (i.rewind(); i.next();)
  {
    if (!first) o += ",";
    first = false;
    o += esc(i.key());
    o += ":";
    if (i.child())
      o += vec(*i.child());
    else if (i())
    {
      RVNGString str = i()->getStr();
      o += g_out && str.size() >= BIN_MIN ? binRef(str.cstr()) : esc(str.cstr());
    }
    else
      o += "null";
  }
  return o + "}";
}

class JsonPainter : public RVNGDrawingInterface
{
public:
  explicit JsonPainter(FILE *f) : m_f(f), m_first(true) { g_out = f; g_first = &m_first; }
private:
  FILE *m_f;
  bool m_first;
  void ev(const char *name, const std::string &payload = std::string())
  {
    fprintf(m_f, "%s\n{\"e\":\"%s\"%s%s}", m_first ? "[" : ",", name, payload.empty() ? "" : ",", payload.c_str());
    m_first = false;
  }
  void evp(const char *name, const RVNGPropertyList &p) { ev(name, "\"p\":" + props(p)); }
public:
  void finish() { fprintf(m_f, m_first ? "[]\n" : "\n]\n"); }
  void startDocument(const RVNGPropertyList &p) override { evp("startDocument", p); }
  void endDocument() override { ev("endDocument"); }
  void setDocumentMetaData(const RVNGPropertyList &p) override { evp("meta", p); }
  void defineEmbeddedFont(const RVNGPropertyList &) override {}
  void startPage(const RVNGPropertyList &p) override { evp("startPage", p); }
  void endPage() override { ev("endPage"); }
  void startMasterPage(const RVNGPropertyList &p) override { evp("startMasterPage", p); }
  void endMasterPage() override { ev("endMasterPage"); }
  void setStyle(const RVNGPropertyList &p) override { evp("setStyle", p); }
  void startLayer(const RVNGPropertyList &p) override { evp("startLayer", p); }
  void endLayer() override { ev("endLayer"); }
  void startEmbeddedGraphics(const RVNGPropertyList &p) override { evp("startEmbeddedGraphics", p); }
  void endEmbeddedGraphics() override { ev("endEmbeddedGraphics"); }
  void openGroup(const RVNGPropertyList &p) override { evp("openGroup", p); }
  void closeGroup() override { ev("closeGroup"); }
  void drawRectangle(const RVNGPropertyList &p) override { evp("rect", p); }
  void drawEllipse(const RVNGPropertyList &p) override { evp("ellipse", p); }
  void drawPolygon(const RVNGPropertyList &p) override { evp("polygon", p); }
  void drawPolyline(const RVNGPropertyList &p) override { evp("polyline", p); }
  void drawPath(const RVNGPropertyList &p) override { evp("path", p); }
  void drawGraphicObject(const RVNGPropertyList &p) override { evp("image", p); }
  void drawConnector(const RVNGPropertyList &p) override { evp("connector", p); }
  void startTextObject(const RVNGPropertyList &p) override { evp("startText", p); }
  void endTextObject() override { ev("endText"); }
  void startTableObject(const RVNGPropertyList &p) override { evp("startTable", p); }
  void openTableRow(const RVNGPropertyList &p) override { evp("openRow", p); }
  void closeTableRow() override { ev("closeRow"); }
  void openTableCell(const RVNGPropertyList &p) override { evp("openCell", p); }
  void closeTableCell() override { ev("closeCell"); }
  void insertCoveredTableCell(const RVNGPropertyList &p) override { evp("coveredCell", p); }
  void endTableObject() override { ev("endTable"); }
  void insertTab() override { ev("tab"); }
  void insertSpace() override { ev("text", "\"t\":\" \""); }
  void insertText(const RVNGString &t) override { ev("text", "\"t\":" + esc(t.cstr())); }
  void insertLineBreak() override { ev("br"); }
  void insertField(const RVNGPropertyList &p) override { evp("field", p); }
  void openOrderedListLevel(const RVNGPropertyList &p) override { evp("openList", p); }
  void openUnorderedListLevel(const RVNGPropertyList &p) override { evp("openList", p); }
  void closeOrderedListLevel() override { ev("closeList"); }
  void closeUnorderedListLevel() override { ev("closeList"); }
  void openListElement(const RVNGPropertyList &p) override { evp("openPara", p); }
  void closeListElement() override { ev("closePara"); }
  void defineParagraphStyle(const RVNGPropertyList &) override {}
  void openParagraph(const RVNGPropertyList &p) override { evp("openPara", p); }
  void closeParagraph() override { ev("closePara"); }
  void defineCharacterStyle(const RVNGPropertyList &) override {}
  void openSpan(const RVNGPropertyList &p) override { evp("openSpan", p); }
  void closeSpan() override { ev("closeSpan"); }
  void openLink(const RVNGPropertyList &) override {}
  void closeLink() override {}
};

int main(int argc, char **argv)
{
  if (argc < 2)
  {
    fprintf(stderr, "usage: pub2json FILE.pub [OUT.json]\n");
    return 2;
  }
  RVNGFileStream input(argv[1]);
  if (!libmspub::MSPUBDocument::isSupported(&input))
  {
    fprintf(stderr, "ERROR: unsupported file format\n");
    return 1;
  }
  FILE *out = argc > 2 ? fopen(argv[2], "wb") : stdout;
  if (!out)
  {
    fprintf(stderr, "ERROR: cannot write %s\n", argv[2]);
    return 1;
  }
  JsonPainter painter(out);
  bool ok = libmspub::MSPUBDocument::parse(&input, &painter);
  painter.finish();
  if (out != stdout)
    fclose(out);
  if (!ok)
  {
    fprintf(stderr, "ERROR: parsing failed\n");
    return 1;
  }
  return 0;
}
