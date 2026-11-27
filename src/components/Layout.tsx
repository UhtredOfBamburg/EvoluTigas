import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Stethoscope,
  BookOpenCheck,
  FileText,
  Calculator,
  Bot,
  Menu,
  Activity,
  ScanText,
  X,
  LogOut,
  Share2,
  Sparkles,
  Search,
  Moon,
  Sun,
  ChevronDown,
  Plus,
  LayoutGrid,
  Columns2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useUser, getProviderLabel } from '@/contexts/UserContext';
import { usePatientTabs } from '@/contexts/PatientTabsContext';
import { PWAInstallButton, OfflineIndicator } from '@/components/PWAInstallButton';
import { useLocalStorage } from '@/hooks/useLocalStorage';

const LazyGlobalCommandPalette = lazy(() =>
  import('@/components/GlobalCommandPalette').then((m) => ({ default: m.GlobalCommandPalette }))
);
const LazyGlobalModals = lazy(() =>
  import('@/components/ExternalAiModal').then((m) => ({ default: m.GlobalModals }))
);

const ROUTE_PRELOADERS: Record<string, () => Promise<unknown>> = {
  '/formularios': () => import('@/pages/Formularios'),
  '/prescricoes': () => import('@/pages/Prescricoes'),
  '/transcritor': () => import('@/pages/TranscritorExames'),
  '/calculadoras': () => import('@/pages/Calculadoras'),
  '/enfermaria': () => import('@/pages/Enfermaria/EnfermariaList'),
  '/ambulatorio': () => import('@/pages/Ambulatorio'),
  '/ai-tools': () => import('@/pages/AiTools'),
  '/formularios/novo': () => import('@/pages/formularios/CriarFormulario'),
  '/dashboard': () => import('@/pages/Dashboard'),
};
const preloadedRoutes = new Set<string>();
function preloadRoute(to: string) {
  if (preloadedRoutes.has(to)) return;
  const loader = ROUTE_PRELOADERS[to];
  if (loader) {
    preloadedRoutes.add(to);
    void loader();
  }
}

export default function Layout() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [isModulesOpen, setIsModulesOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [nightMode, setNightMode] = useLocalStorage<boolean>('evolutigas_night_mode_v1', false);

  const location = useLocation();
  const navigate = useNavigate();
  const modulesRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const {
    currentUser,
    logout,
    dailyLimit,
    remainingToday,
    isShareModalOpen,
    setIsShareModalOpen,
    isAiModalOpen,
    setIsAiModalOpen,
  } = useUser();

  const {
    tabs,
    activeTab,
    selectTab,
    addTab,
    closeTab,
  } = usePatientTabs();

  useEffect(() => {
    setIsMobileMenuOpen(false);
    setIsModulesOpen(false);
    setIsUserMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.documentElement.classList.toggle('night-shift', Boolean(nightMode));
  }, [nightMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setIsModulesOpen(false);
        setIsUserMenuOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (modulesRef.current && !modulesRef.current.contains(target)) {
        setIsModulesOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(target)) {
        setIsUserMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, []);

  const activeProvider = currentUser?.aiConnections?.activeProvider || 'builtin';
  const activeAiLabel =
    activeProvider === 'builtin'
      ? `IA Grátis (${remainingToday}/${dailyLimit})`
      : `${getProviderLabel(activeProvider)} Ativo`;

  const primaryNav = [
    { to: '/', icon: Columns2, label: 'Estúdio Dual', mobileLabel: 'Estúdio' },
    { to: '/formularios', icon: FileText, label: 'Formulários', mobileLabel: 'PDFs' },
    { to: '/prescricoes', icon: BookOpenCheck, label: 'Prescrições', mobileLabel: 'Guias' },
    { to: '/transcritor', icon: ScanText, label: 'Exames', mobileLabel: 'Exames' },
    { to: '/calculadoras', icon: Calculator, label: 'Calculadoras', mobileLabel: 'Calcs' },
  ];

  const optionalModules = [
    { to: '/enfermaria', icon: Activity, label: 'Enfermaria', desc: 'Censo e evolução por leito' },
    { to: '/ambulatorio', icon: Stethoscope, label: 'Ambulatório', desc: 'Lista de retorno e notas' },
    { to: '/ai-tools', icon: Bot, label: 'Redação IA', desc: 'Adaptador e sumário de alta' },
    { to: '/formularios/novo', icon: Plus, label: 'Importar Novo PDF', desc: 'Mapear campos em PDF oficial' },
    { to: '/dashboard', icon: LayoutGrid, label: 'Menu Inicial Clássico', desc: 'Visão geral de atalhos' },
  ];

  const mobileBottomNav = [
    ...primaryNav.filter((item) => item.to !== '/transcritor'),
    { to: '/enfermaria', icon: Activity, label: 'Enfermaria', mobileLabel: 'Enferm.' },
  ];

  const isOptionalRoute = optionalModules.some(
    (m) => location.pathname === m.to || location.pathname.startsWith(`${m.to}/`)
  );

  const preloadOptionalModules = () => {
    optionalModules.forEach((m) => preloadRoute(m.to));
  };

  return (
    <div className="flex flex-col h-screen w-full bg-[#F9F8F5] text-slate-900 font-sans overflow-hidden">
      {/* Editorial Contido Topbar */}
      <header className="shrink-0 bg-white border-b border-[#E6E3DC] print:hidden z-40">
        <div className="max-w-[1680px] mx-auto px-3 sm:px-5 h-13 flex items-center justify-between gap-2">
          {/* Left: Brand + Primary Navigation */}
          <div className="flex items-center gap-2 lg:gap-4 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex items-center gap-2 shrink-0 group focus:outline-none"
            >
              <div className="w-7 h-7 rounded-lg bg-teal-700 text-white flex items-center justify-center shadow-2xs group-hover:bg-teal-800 transition-colors">
                <Activity className="w-4 h-4" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="font-bold text-base tracking-tight text-slate-900">EvoluTigas</span>
                <span className="hidden xl:inline-block text-[10px] font-semibold uppercase tracking-wider text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded">
                  HCUFG
                </span>
              </div>
            </button>

            <nav className="hidden md:flex items-center gap-0.5 lg:gap-1" aria-label="Navegação principal">
              {primaryNav.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onMouseEnter={() => preloadRoute(item.to)}
                  onFocus={() => preloadRoute(item.to)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-1 lg:gap-1.5 px-1.5 lg:px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0',
                      isActive
                        ? 'bg-teal-50 text-teal-900 border border-teal-200/80'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-[#F4F2EC] border border-transparent'
                    )
                  }
                >
                  <item.icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="lg:hidden">{item.mobileLabel}</span>
                  <span className="hidden lg:inline">{item.label}</span>
                </NavLink>
              ))}

              {/* Módulos Opcionais Dropdown */}
              <div
                ref={modulesRef}
                className="relative"
                onMouseEnter={preloadOptionalModules}
                onFocus={preloadOptionalModules}
              >
                <button
                  type="button"
                  onClick={() => setIsModulesOpen((v) => !v)}
                  aria-expanded={isModulesOpen}
                  className={cn(
                    'flex items-center gap-1 px-1.5 lg:px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border',
                    isModulesOpen || isOptionalRoute
                      ? 'bg-teal-50 text-teal-900 border-teal-200/80'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-[#F4F2EC] border-transparent'
                  )}
                >
                  <span className="xl:hidden">Módulos</span>
                  <span className="hidden xl:inline">Enfermaria · Amb</span>
                  <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', isModulesOpen && 'rotate-180')} />
                </button>

                {isModulesOpen && (
                  <div className="absolute left-0 mt-1.5 w-64 rounded-xl border border-[#E6E3DC] bg-white shadow-xl py-1.5 z-50">
                    <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Módulos Opcionais
                    </div>
                    {optionalModules.map((mod) => (
                      <button
                        key={mod.to}
                        type="button"
                        onClick={() => {
                          setIsModulesOpen(false);
                          navigate(mod.to);
                        }}
                        className={cn(
                          'w-full px-3 py-2 text-left flex items-start gap-2.5 hover:bg-[#F4F2EC] transition-colors',
                          location.pathname === mod.to && 'bg-teal-50/70'
                        )}
                      >
                        <mod.icon className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900">{mod.label}</div>
                          <div className="text-[11px] text-slate-500 truncate">{mod.desc}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </nav>
          </div>

          {/* Right: Command Palette, Night Shift & User Popover */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsCommandOpen(true)}
              onMouseEnter={() => {
                void import('@/components/GlobalCommandPalette');
              }}
              onFocus={() => {
                void import('@/components/GlobalCommandPalette');
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-[#F9F8F5] hover:bg-[#EFECE5] text-slate-600 border border-[#E6E3DC] transition-colors"
              title="Buscar aba, leito, protocolo ou calculadora (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span className="hidden xl:inline text-slate-500">Buscar...</span>
              <kbd className="hidden lg:inline text-[10px] font-mono text-slate-400 bg-white px-1 py-0.2 rounded border border-slate-200">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setNightMode((prev) => !prev)}
              title={nightMode ? 'Voltar para Modo Claro' : 'Ativar Modo Plantão Noturno'}
              aria-label={nightMode ? 'Voltar para Modo Claro' : 'Ativar Modo Plantão Noturno'}
              className="p-2 rounded-lg text-slate-500 hover:text-teal-800 hover:bg-[#F4F2EC] transition-colors"
            >
              {nightMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            {currentUser && (
              <div ref={userMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIsUserMenuOpen((v) => !v)}
                  className="flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-lg border border-[#E6E3DC] bg-white hover:bg-[#F4F2EC] transition-colors"
                >
                  <div className="w-6 h-6 rounded-full bg-teal-100 text-teal-800 flex items-center justify-center font-bold text-[11px] shrink-0">
                    {currentUser.name.slice(0, 2).toUpperCase()}
                  </div>
                  <span className="hidden sm:inline text-xs font-semibold text-slate-700 max-w-[90px] truncate">
                    {currentUser.name}
                  </span>
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </button>

                {isUserMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-64 rounded-xl border border-[#E6E3DC] bg-white shadow-xl p-2 space-y-1.5 z-50">
                    <div className="px-2.5 py-1.5 border-b border-slate-100">
                      <p className="text-xs font-bold text-slate-900 truncate">{currentUser.name}</p>
                      <p className="text-[11px] text-teal-700">Espaço Individual Ativo</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        setIsAiModalOpen(true);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold bg-teal-50/60 hover:bg-teal-50 text-teal-900 border border-teal-200 transition-colors"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <Sparkles className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <span className="truncate">{activeAiLabel}</span>
                      </span>
                      <span className="text-[10px] font-bold text-teal-700">Configurar</span>
                    </button>

                    <PWAInstallButton />

                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        setIsShareModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5 text-teal-700" />
                      Compartilhar com a Turma
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        logout();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Trocar de conta ou sair
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              className="md:hidden p-2 text-slate-600 hover:bg-[#F4F2EC] rounded-lg"
              onClick={() => setIsMobileMenuOpen((v) => !v)}
              aria-label="Abrir menu completo"
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Drawer for All Modules */}
        {isMobileMenuOpen && (
          <div className="md:hidden border-t border-[#E6E3DC] bg-white px-3 py-2.5 space-y-1">
            {[...primaryNav, ...optionalModules].map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold',
                    isActive ? 'bg-teal-50 text-teal-800' : 'text-slate-700 hover:bg-slate-50'
                  )
                }
              >
                <item.icon className="w-4 h-4 text-teal-700 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </div>
        )}

        {/* Row 2: Global Multi-Patient Tabs Strip */}
        <div className="bg-[#F4F2EC] border-t border-[#E6E3DC] px-3 sm:px-5">
          <div className="max-w-[1680px] mx-auto flex items-center gap-1.5 py-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0 mr-1 hidden sm:inline">
              Abas ({tabs.length}):
            </span>

            {tabs.map((tab, idx) => {
              const isActive = tab.id === activeTab.id;
              const label = tab.nome.trim() || `Paciente ${idx + 1}`;
              return (
                <div
                  key={tab.id}
                  className={cn(
                    'group inline-flex items-center gap-1.5 rounded-lg border text-xs transition-all shrink-0',
                    isActive
                      ? 'bg-white text-slate-900 border-[#CFC9BE] shadow-2xs ring-1 ring-teal-700/15'
                      : 'bg-[#EBE7DD]/80 text-slate-600 border-transparent hover:bg-white/80 hover:text-slate-900'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => selectTab(tab.id)}
                    className="flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 max-w-[210px] truncate"
                    title={`${label}${tab.prontuario ? ` · Prontuário #${tab.prontuario}` : ''} · ${tab.docs.length} formulário(s)`}
                  >
                    <span
                      className={cn(
                        'w-2 h-2 rounded-full shrink-0',
                        isActive ? 'bg-teal-700' : 'bg-slate-400'
                      )}
                    />
                    <span className={cn('truncate', isActive ? 'font-semibold' : 'font-medium')}>
                      {label}
                    </span>
                    {tab.prontuario.trim() && (
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        #{tab.prontuario.trim()}
                      </span>
                    )}
                    <span
                      className={cn(
                        'text-[10px] px-1 rounded font-semibold shrink-0',
                        isActive ? 'bg-teal-50 text-teal-800' : 'bg-white/70 text-slate-500'
                      )}
                    >
                      {tab.docs.length}
                    </span>
                  </button>

                  {tabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      aria-label={`Fechar aba ${label}`}
                      className="pr-1.5 pl-0.5 py-1 text-slate-400 hover:text-red-600 opacity-70 group-hover:opacity-100 transition-opacity"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => {
                addTab();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-teal-800 hover:bg-white border border-dashed border-teal-700/40 hover:border-teal-700 transition-colors shrink-0"
              title="Abrir nova aba de paciente isolada"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Aba</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-4 md:p-5 pb-20 md:pb-6 custom-scrollbar">
        <Outlet />
      </main>

      {/* Mobile Bottom Tab Bar (One-Handed Shift Navigation) */}
      <nav
        aria-label="Navegação rápida mobile"
        className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E6E3DC] px-1 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))] print:hidden"
      >
        <div className="grid grid-cols-5 gap-0.5 max-w-md mx-auto">
          {mobileBottomNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[10px] font-medium transition-colors',
                  isActive
                    ? 'text-teal-800 font-semibold bg-teal-50/80'
                    : 'text-slate-500 hover:text-slate-800'
                )
              }
            >
              <item.icon className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full px-0.5">{item.mobileLabel}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      {/* Offline Banner */}
      <OfflineIndicator />

      {/* Global Search Palette (Ctrl+K) — lazy loaded on first open */}
      {isCommandOpen && (
        <Suspense fallback={null}>
          <LazyGlobalCommandPalette isOpen={isCommandOpen} onClose={() => setIsCommandOpen(false)} />
        </Suspense>
      )}

      {/* Global Modals (Google Gemini & Share with Classmates) — lazy loaded on demand */}
      {(isAiModalOpen || isShareModalOpen) && (
        <Suspense fallback={null}>
          <LazyGlobalModals />
        </Suspense>
      )}
    </div>
  );
}
