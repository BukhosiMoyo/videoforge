import { useAuth } from "@/_core/hooks/useAuth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { getLoginUrl } from "@/const";
import { useIsMobile } from "@/hooks/useMobile";
import { trpc } from "@/lib/trpc";
import {
  ChevronDown,
  Clapperboard,
  Film,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Map,
  Mic2,
  PanelLeft,
  Play,
  Plus,
  Settings,
  UserSquare2,
  Zap,
  Sparkles,
} from "lucide-react";
import CreateVideoWizard from "./CreateVideoWizard";
import { CSSProperties, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { DashboardLayoutSkeleton } from "./DashboardLayoutSkeleton";

const SIDEBAR_WIDTH_KEY = "vf-sidebar-width";
const DEFAULT_WIDTH = 260;
const MIN_WIDTH = 210;
const MAX_WIDTH = 360;

// Navigation items shown when INSIDE a project
const projectNavGroups = [
  {
    label: "Project",
    items: [
      { icon: LayoutDashboard, label: "Overview", subpath: "" },
      { icon: Map, label: "Roadmap", subpath: "/roadmap" },
    ],
  },
  {
    label: "Production",
    items: [
      { icon: Clapperboard, label: "Script Studio", subpath: "/scripts" },
      { icon: Mic2, label: "Voices", subpath: "/voices" },
      { icon: Zap, label: "Render Queue", subpath: "/render" },
    ],
  },
  {
    label: "Output",
    items: [
      { icon: Film, label: "Video Library", subpath: "/library" },
      { icon: UserSquare2, label: "Presenter", subpath: "/presenter" },
    ],
  },
  {
    label: "Config",
    items: [
      { icon: Settings, label: "Settings", subpath: "/settings" },
    ],
  },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH;
  });
  const { loading, user } = useAuth();

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);

  if (loading) return <DashboardLayoutSkeleton />;

  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <div className="flex flex-col items-center gap-8 p-8 max-w-md w-full">
          <div className="flex flex-col items-center gap-3">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center">
                <Play className="w-5 h-5 text-primary" />
              </div>
              <span className="text-xl font-bold tracking-tight gradient-text">VideoForge Studio</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-center">Sign in to continue</h1>
            <p className="text-sm text-muted-foreground text-center max-w-sm">
              Your video production studio awaits. Sign in to access your projects, scripts, and video library.
            </p>
          </div>
          <div className="w-full space-y-3">
            <Button
              onClick={() => { window.location.href = getLoginUrl(); }}
              size="lg"
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg"
            >
              Sign in with Manus
            </Button>
            <Button
              onClick={() => { window.location.href = "/api/auth/dev-login"; }}
              size="lg"
              variant="outline"
              className="w-full border-primary/20 hover:bg-primary/5 text-foreground"
            >
              Local Dev Auto-Login
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}>
      <DashboardLayoutContent setSidebarWidth={setSidebarWidth}>
        {children}
      </DashboardLayoutContent>
    </SidebarProvider>
  );
}

function DashboardLayoutContent({
  children,
  setSidebarWidth,
}: {
  children: React.ReactNode;
  setSidebarWidth: (w: number) => void;
}) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const { state, toggleSidebar } = useSidebar();
  const isCollapsed = state === "collapsed";
  const [isResizing, setIsResizing] = useState(false);
  const [showCreateWizard, setShowCreateWizard] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();

  // Detect if we're inside a project from the URL.
  // useParams only works inside a <Route>; DashboardLayout wraps the Switch,
  // so we parse the path directly. This works on every project sub-route.
  const projectIdMatch = location.match(/^\/projects\/(\d+)/);
  const projectId = projectIdMatch ? parseInt(projectIdMatch[1], 10) : null;
  const isInsideProject = !!projectId && !isNaN(projectId);

  // Fetch all projects for the switcher
  const { data: allProjects = [] } = trpc.projects.list.useQuery(undefined, {
    staleTime: 30_000,
  });

  // Fetch current project name for the header
  const { data: currentProject } = trpc.projects.get.useQuery(
    { id: projectId ?? 0 },
    { enabled: isInsideProject }
  );

  // Resolve active label for mobile header
  const activeLabel = isInsideProject
    ? (projectNavGroups.flatMap(g => g.items).find(i => {
        const fullPath = `/projects/${projectId}${i.subpath}`;
        return i.subpath === "" ? location === `/projects/${projectId}` : location.startsWith(fullPath);
      })?.label ?? currentProject?.name ?? "Project")
    : "Dashboard";

  useEffect(() => {
    if (isCollapsed) setIsResizing(false);
  }, [isCollapsed]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isResizing) return;
      const left = sidebarRef.current?.getBoundingClientRect().left ?? 0;
      const w = e.clientX - left;
      if (w >= MIN_WIDTH && w <= MAX_WIDTH) setSidebarWidth(w);
    };
    const onUp = () => setIsResizing(false);
    if (isResizing) {
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);

  return (
    <>
      <div className="relative" ref={sidebarRef}>
        <Sidebar collapsible="icon" className="border-r border-border/50" disableTransition={isResizing}>
          {/* Header */}
          <SidebarHeader className="h-16 justify-center border-b border-border/50 bg-gradient-to-b from-blue-950/30 to-transparent">
            <div className="flex items-center gap-3 px-3">
              <button
                onClick={toggleSidebar}
                className="h-8 w-8 flex items-center justify-center hover:bg-blue-500/10 rounded-lg transition-colors shrink-0"
                aria-label="Toggle navigation"
              >
                <PanelLeft className="h-4 w-4 text-muted-foreground" />
              </button>
              {!isCollapsed && (
                <button
                  onClick={() => setLocation("/")}
                  className="flex items-center gap-2 min-w-0 hover:opacity-80 transition-opacity"
                >
                  <div className="w-6 h-6 rounded-md bg-gradient-to-br from-blue-500/30 to-indigo-500/20 border border-blue-500/20 flex items-center justify-center shrink-0 shadow-sm shadow-blue-500/10">
                    <Play className="w-3 h-3 text-blue-400" />
                  </div>
                  <span className="font-bold text-sm tracking-tight truncate bg-gradient-to-r from-blue-400 to-indigo-400 bg-clip-text text-transparent">
                    VideoForge
                  </span>
                </button>
              )}
            </div>
          </SidebarHeader>

          <SidebarContent className="gap-0 py-2">
            {isInsideProject ? (
              <>
                {/* Project switcher */}
                {!isCollapsed && (
                  <div className="px-3 pb-2 pt-1">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-accent/30 hover:bg-accent/50 border border-border/40 transition-colors text-left group">
                          <div
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: currentProject?.brandPrimary ?? "#7C3AED" }}
                          />
                          <span className="text-xs font-semibold truncate flex-1 text-foreground">
                            {currentProject?.name ?? "Loading…"}
                          </span>
                          <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0 group-hover:text-foreground transition-colors" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-52">
                        <DropdownMenuLabel className="text-[11px] text-muted-foreground uppercase tracking-wider">
                          Switch project
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {allProjects.map(p => (
                          <DropdownMenuItem
                            key={p.id}
                            onClick={() => setLocation(`/projects/${p.id}`)}
                            className="gap-2 cursor-pointer"
                          >
                            <div
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: p.brandPrimary ?? "#7C3AED" }}
                            />
                            <span className="truncate text-sm">{p.name}</span>
                            {p.id === projectId && (
                              <Badge variant="secondary" className="ml-auto text-[10px] px-1.5 py-0">active</Badge>
                            )}
                          </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => setLocation("/")}
                          className="gap-2 cursor-pointer text-primary"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span className="text-sm">New project</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}

                {/* Project-scoped nav */}
                {projectNavGroups.map(group => (
                  <SidebarGroup key={group.label} className="px-2 py-1">
                    {!isCollapsed && (
                      <SidebarGroupLabel className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60 px-2 mb-1">
                        {group.label}
                      </SidebarGroupLabel>
                    )}
                    <SidebarMenu>
                      {group.items.map(item => {
                        const fullPath = `/projects/${projectId}${item.subpath}`;
                        const isActive = item.subpath === ""
                          ? location === `/projects/${projectId}`
                          : location === fullPath || location.startsWith(fullPath + "/");
                        return (
                          <SidebarMenuItem key={item.subpath}>
                            <SidebarMenuButton
                              isActive={isActive}
                              onClick={() => setLocation(fullPath)}
                              tooltip={item.label}
                              className={`h-9 transition-all font-medium ${isActive ? "bg-blue-500/10 text-blue-300 border border-blue-500/20 shadow-sm shadow-blue-500/5" : ""}`}
                            >
                              <item.icon className={`h-4 w-4 shrink-0 ${isActive ? "text-blue-400" : ""}`} />
                              <span>{item.label}</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        );
                      })}
                    </SidebarMenu>
                  </SidebarGroup>
                ))}

                {/* Create Video CTA */}
                <div className="px-3 pt-3 pb-1">
                  <button
                    onClick={() => setShowCreateWizard(true)}
                    className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-blue-600/90 to-indigo-600/90 hover:from-blue-500 hover:to-indigo-500 text-white font-semibold text-sm shadow-md shadow-blue-500/20 transition-all ${isCollapsed ? "justify-center" : ""}`}
                  >
                    <Sparkles className="w-4 h-4 shrink-0" />
                    {!isCollapsed && <span>Create Video</span>}
                  </button>
                </div>

                {/* Back to all projects */}
                {!isCollapsed && (
                  <div className="px-3 mt-auto pt-1">
                    <button
                      onClick={() => setLocation("/")}
                      className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors py-1.5 px-2 rounded-md hover:bg-accent/30 w-full"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      All projects
                    </button>
                  </div>
                )}
              </>
            ) : (
              /* Global nav — no project selected */
              <>
                <SidebarGroup className="px-2 py-1">
                  {!isCollapsed && (
                    <SidebarGroupLabel className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60 px-2 mb-1">
                      Navigation
                    </SidebarGroupLabel>
                  )}
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={location === "/"}
                        onClick={() => setLocation("/")}
                        tooltip="Dashboard"
                        className="h-9 font-medium"
                      >
                        <LayoutDashboard className={`h-4 w-4 shrink-0 ${location === "/" ? "text-primary" : ""}`} />
                        <span>Dashboard</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroup>

                {/* Disabled project nav — visible but locked until a project is created */}
                {projectNavGroups.map(group => (
                  <SidebarGroup key={group.label} className="px-2 py-1 opacity-40">
                    {!isCollapsed && (
                      <SidebarGroupLabel className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60 px-2 mb-1">
                        {group.label}
                      </SidebarGroupLabel>
                    )}
                    <SidebarMenu>
                      {group.items.map(item => (
                        <SidebarMenuItem key={item.subpath}>
                          <SidebarMenuButton
                            disabled
                            tooltip={isCollapsed ? `${item.label} — create a project first` : item.label}
                            className="h-9 font-medium cursor-not-allowed pointer-events-none"
                          >
                            <item.icon className="h-4 w-4 shrink-0" />
                            <span>{item.label}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      ))}
                    </SidebarMenu>
                  </SidebarGroup>
                ))}

                {/* Hint text */}
                {!isCollapsed && (
                  <div className="px-4 pt-2 pb-1">
                    <p className="text-[11px] text-muted-foreground/50 leading-relaxed">
                      Create a project to unlock the full studio.
                    </p>
                  </div>
                )}
              </>
            )}
          </SidebarContent>

          {/* Footer */}
          <SidebarFooter className="p-3 border-t border-border/50">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-accent/50 transition-colors w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Avatar className="h-8 w-8 border border-border shrink-0">
                    <AvatarFallback className="text-xs font-semibold bg-primary/20 text-primary">
                      {user?.name?.charAt(0).toUpperCase() ?? "U"}
                    </AvatarFallback>
                  </Avatar>
                  {!isCollapsed && (
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold truncate leading-none">{user?.name || "User"}</p>
                      <p className="text-[11px] text-muted-foreground truncate mt-1">{user?.email || ""}</p>
                    </div>
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={logout} className="cursor-pointer text-destructive focus:text-destructive">
                  <LogOut className="mr-2 h-4 w-4" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarFooter>
        </Sidebar>

        {/* Resize handle */}
        {!isCollapsed && (
          <div
            className="absolute top-0 right-0 w-1 h-full cursor-col-resize hover:bg-primary/30 transition-colors"
            style={{ zIndex: 50 }}
            onMouseDown={() => setIsResizing(true)}
          />
        )}
      </div>

      {isInsideProject && projectId && (
        <CreateVideoWizard
          open={showCreateWizard}
          onOpenChange={setShowCreateWizard}
          projectId={projectId}
        />
      )}

      <SidebarInset>
        {isMobile && (
          <div className="flex border-b border-border/50 h-14 items-center justify-between bg-background/95 px-4 backdrop-blur sticky top-0 z-40">
            <div className="flex items-center gap-3">
              <SidebarTrigger className="h-8 w-8 rounded-lg" />
              <span className="font-semibold text-sm">{activeLabel}</span>
            </div>
          </div>
        )}
        <main className="flex-1 min-h-screen">{children}</main>
      </SidebarInset>
    </>
  );
}
