//+------------------------------------------------------------------+
//| Olin Trade Copier — compte MAÎTRE (MetaTrader 5)                  |
//| Envoie la photo des positions ouvertes au serveur Olin Terminal. |
//| MT5 : Outils > Options > Expert Advisors > autoriser WebRequest  |
//|       pour l'URL du serveur (ex : https://olin-terminal.vercel.app)|
//+------------------------------------------------------------------+
#property copyright "Olinvest"
#property version   "1.00"
#property strict

input string ServerUrl   = "https://tradeera-terminal.vercel.app"; // URL du terminal
input string LicenceKey  = "";                                     // Clé de licence
input string ChannelId   = "";                                     // Identifiant du canal
input string ChannelSecret = "";                                   // Secret du canal (maître uniquement)
input int    IntervalMs  = 1000;                                   // Fréquence d'envoi
input long   MagicFilter = -1;                                     // -1 = toutes les positions

string g_last = "";
datetime g_lastSent = 0;

int OnInit()
{
   if(LicenceKey == "" || ChannelId == "" || ChannelSecret == "")
   { Alert("Olin Copier : renseignez la licence, le canal et le secret."); return INIT_PARAMETERS_INCORRECT; }
   EventSetMillisecondTimer(MathMax(250, IntervalMs));
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { EventKillTimer(); }

string Num(double v, int d) { return DoubleToString(v, d); }

string BuildPositions()
{
   string s = "[";
   int n = 0;
   for(int i = 0; i < PositionsTotal(); i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0 || !PositionSelectByTicket(ticket)) continue;
      if(MagicFilter >= 0 && PositionGetInteger(POSITION_MAGIC) != MagicFilter) continue;
      string sym = PositionGetString(POSITION_SYMBOL);
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      if(n++ > 0) s += ",";
      s += "{\"ticket\":" + (string)ticket +
           ",\"symbol\":\"" + sym + "\"" +
           ",\"type\":\"" + (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY ? "buy" : "sell") + "\"" +
           ",\"volume\":" + Num(PositionGetDouble(POSITION_VOLUME), 2) +
           ",\"price\":" + Num(PositionGetDouble(POSITION_PRICE_OPEN), dg) +
           ",\"sl\":" + Num(PositionGetDouble(POSITION_SL), dg) +
           ",\"tp\":" + Num(PositionGetDouble(POSITION_TP), dg) +
           ",\"time\":" + (string)(long)PositionGetInteger(POSITION_TIME) + "}";
   }
   return s + "]";
}

void OnTimer()
{
   string positions = BuildPositions();
   // On renvoie au moins toutes les 10 s même sans changement (signal de vie)
   if(positions == g_last && TimeCurrent() - g_lastSent < 10) return;
   string body = "{\"key\":\"" + LicenceKey + "\",\"account\":\"" + (string)AccountInfoInteger(ACCOUNT_LOGIN) +
                 "\",\"channel\":\"" + ChannelId + "\",\"secret\":\"" + ChannelSecret +
                 "\",\"balance\":" + Num(AccountInfoDouble(ACCOUNT_BALANCE), 2) + ",\"positions\":" + positions + "}";
   char data[], result[];
   string headers = "Content-Type: application/json\r\n", resHeaders;
   StringToCharArray(body, data, 0, StringLen(body), CP_UTF8);
   int code = WebRequest("POST", ServerUrl + "/api/copier/snapshot", headers, 5000, data, result, resHeaders);
   if(code == 200) { g_last = positions; g_lastSent = TimeCurrent(); }
   else if(code == -1) Print("Olin Copier : WebRequest refusé (autorisez l'URL dans les options MT5), erreur ", GetLastError());
   else Print("Olin Copier : réponse ", code, " ", CharArrayToString(result, 0, -1, CP_UTF8));
}
