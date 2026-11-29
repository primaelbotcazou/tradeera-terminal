//+------------------------------------------------------------------+
//| Olin Trade Copier — compte SUIVEUR (MetaTrader 5)                 |
//| Lit la photo des positions du maître et se resynchronise :        |
//| ouvre les positions manquantes, ferme celles qui ont disparu,     |
//| aligne SL/TP. Chaque copie porte le commentaire "OLIN#<ticket>".  |
//+------------------------------------------------------------------+
#property copyright "Olinvest"
#property version   "1.00"
#property strict
#include <Trade/Trade.mqh>

input string ServerUrl     = "https://tradeera-terminal.vercel.app"; // URL du terminal
input string LicenceKey    = "";        // Clé de licence
input string ChannelId     = "";        // Canal à suivre
input double LotMultiplier = 1.0;       // Multiplicateur de lot
input double FixedLot      = 0.0;       // Lot fixe (0 = multiplicateur)
input string SymbolSuffix  = "";        // Suffixe courtier (ex : ".m", "pro")
input int    MaxSlippagePts = 30;       // Glissement max (points)
input int    MaxAgeSec     = 30;        // Ignorer une photo plus vieille que
input bool   CopySLTP      = true;      // Copier SL / TP
input int    IntervalMs    = 1000;      // Fréquence de lecture
input long   Magic         = 770011;    // Magic number des copies

CTrade trade;

struct MasterPos { long ticket; string symbol; bool buy; double volume; double sl; double tp; };
MasterPos g_pos[];

int OnInit()
{
   if(LicenceKey == "" || ChannelId == "") { Alert("Olin Copier : renseignez la licence et le canal."); return INIT_PARAMETERS_INCORRECT; }
   trade.SetExpertMagicNumber(Magic);
   trade.SetDeviationInPoints(MaxSlippagePts);
   EventSetMillisecondTimer(MathMax(250, IntervalMs));
   return INIT_SUCCEEDED;
}
void OnDeinit(const int reason) { EventKillTimer(); }

// --- mini lecteur JSON pour le format connu de l'API -----------------
string JStr(const string obj, const string key)
{
   int p = StringFind(obj, "\"" + key + "\":"); if(p < 0) return "";
   p += StringLen(key) + 3;
   if(StringGetCharacter(obj, p) == '"') { int e = StringFind(obj, "\"", p + 1); return StringSubstr(obj, p + 1, e - p - 1); }
   int e = p; while(e < StringLen(obj)) { ushort c = StringGetCharacter(obj, e); if(c == ',' || c == '}' || c == ']') break; e++; }
   return StringSubstr(obj, p, e - p);
}

bool Fetch(int &age)
{
   string url = ServerUrl + "/api/copier/snapshot?key=" + LicenceKey + "&account=" + (string)AccountInfoInteger(ACCOUNT_LOGIN) + "&channel=" + ChannelId;
   char data[], result[]; string resHeaders;
   int code = WebRequest("GET", url, "", 5000, data, result, resHeaders);
   string body = CharArrayToString(result, 0, -1, CP_UTF8);
   if(code != 200) { if(code == -1) Print("Olin Copier : autorisez l'URL dans les options MT5 (WebRequest)"); else Print("Olin Copier : ", code, " ", body); return false; }
   age = (int)StringToInteger(JStr(body, "age"));
   int start = StringFind(body, "\"positions\":[");
   ArrayResize(g_pos, 0);
   if(start < 0) return true;
   int p = start + 13;
   while(true)
   {
      int a = StringFind(body, "{", p); if(a < 0) break;
      int b = StringFind(body, "}", a); if(b < 0) break;
      string o = StringSubstr(body, a, b - a + 1);
      MasterPos m;
      m.ticket = StringToInteger(JStr(o, "ticket"));
      m.symbol = JStr(o, "symbol") + SymbolSuffix;
      m.buy    = JStr(o, "type") == "buy";
      m.volume = StringToDouble(JStr(o, "volume"));
      m.sl     = StringToDouble(JStr(o, "sl"));
      m.tp     = StringToDouble(JStr(o, "tp"));
      int n = ArraySize(g_pos); ArrayResize(g_pos, n + 1); g_pos[n] = m;
      p = b + 1;
   }
   return true;
}

double NormLot(const string sym, double lot)
{
   double step = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP), mn = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN), mx = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
   if(step <= 0) step = 0.01;
   lot = MathFloor(lot / step) * step;
   return MathMax(mn, MathMin(mx, lot));
}

long CopyOf(ulong ticket) // ticket maître d'une position copiée, ou -1
{
   if(!PositionSelectByTicket(ticket) || PositionGetInteger(POSITION_MAGIC) != Magic) return -1;
   string c = PositionGetString(POSITION_COMMENT);
   if(StringFind(c, "OLIN#") != 0) return -1;
   return StringToInteger(StringSubstr(c, 5));
}

void OnTimer()
{
   int age = 0;
   if(!Fetch(age)) return;
   if(age > MaxAgeSec) { Comment("Olin Copier : maître inactif depuis ", age, " s"); return; }

   // 1) Fermer les copies dont la position maître a disparu, aligner SL/TP sinon
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      ulong t = PositionGetTicket(i);
      long master = CopyOf(t); if(master < 0) continue;
      int k = -1; for(int j = 0; j < ArraySize(g_pos); j++) if(g_pos[j].ticket == master) { k = j; break; }
      if(k < 0) { trade.PositionClose(t); continue; }
      if(CopySLTP && (MathAbs(PositionGetDouble(POSITION_SL) - g_pos[k].sl) > _Point || MathAbs(PositionGetDouble(POSITION_TP) - g_pos[k].tp) > _Point))
         trade.PositionModify(t, g_pos[k].sl, g_pos[k].tp);
   }
   // 2) Ouvrir les positions maître pas encore copiées
   for(int j = 0; j < ArraySize(g_pos); j++)
   {
      bool exists = false;
      for(int i = 0; i < PositionsTotal(); i++) if(CopyOf(PositionGetTicket(i)) == g_pos[j].ticket) { exists = true; break; }
      if(exists) continue;
      string sym = g_pos[j].symbol;
      if(!SymbolSelect(sym, true)) { Print("Olin Copier : symbole introuvable ", sym); continue; }
      double lot = NormLot(sym, FixedLot > 0 ? FixedLot : g_pos[j].volume * LotMultiplier);
      string cm = "OLIN#" + (string)g_pos[j].ticket;
      double sl = CopySLTP ? g_pos[j].sl : 0, tp = CopySLTP ? g_pos[j].tp : 0;
      if(g_pos[j].buy) trade.Buy(lot, sym, 0, sl, tp, cm); else trade.Sell(lot, sym, 0, sl, tp, cm);
   }
   Comment("Olin Copier : connecté · ", ArraySize(g_pos), " position(s) maître · photo de ", age, " s");
}
