# 2. The page is cut, not rebuilt

Reading HTML into a tree and writing it out again changes quotes, spaces and tags that nobody asked to change. Regular expressions don't have that problem, but they find tags inside comments and scripts.

So `parse5` reads the page as a browser would and says where each section begins and ends, and the change is made at that place in the original text. Every other character stays. Hiding a section and showing it again gives back the same file.

**The price:** a section has to be closed. HTML allows some tags to stay open, and a page with an open section is refused at `init`.
