#include <windows.h>
#include <fstream>
#include <string>
int main(int argc,char** argv) {
 if(argc!=2) return 2;
 if (!OpenClipboard(nullptr)) return 3;
 std::string base=argv[1];
 for (auto [name,id]: {std::pair{"text", (UINT)CF_UNICODETEXT},
   std::pair{"html",RegisterClipboardFormatW(L"HTML Format")},
   std::pair{"history",RegisterClipboardFormatW(L"CanIncludeInClipboardHistory")},
   std::pair{"cloud",RegisterClipboardFormatW(L"CanUploadToCloudClipboard")}}) {
  if (!IsClipboardFormatAvailable(id)) continue;
  HANDLE block=GetClipboardData(id);
  const char* data=(const char*)GlobalLock(block);
  if(!data) return 4;
  std::ofstream out(base+"."+name,std::ios::binary);
  out.write(data,GlobalSize(block));
  GlobalUnlock(block);
 }
 CloseClipboard();
}
