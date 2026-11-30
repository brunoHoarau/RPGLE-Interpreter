dcl-f clients usage(*update : *output) keyed;
dcl-pr calctax extpgm('CALCTAX');
  base packed(7:2) const;
  taxe packed(7:2);
end-pr;
dcl-s total packed(7:2);
dcl-s demarre int(10);
dcl-s ds_date date(*iso);

begsr *inzsr;
  demarre = 99;
endsr;

dcl-proc ajoute;
  dcl-pi *n packed(7:2);
    montant packed(7:2);
    bonus packed(7:2) options(*nopass);
  end-pi;
  total += montant;
  if %parms() >= 2;
    total += bonus;
  endif;
  montant = montant * 2;
  return total + demarre;
end-proc;

dcl-proc cherche;
  dcl-pi *n char(10);
    num int(10) const;
  end-pi;
  chain num clientsf;
  if %found(clients);
    return nom;
  endif;
  return 'ABSENT';
end-proc;

dcl-proc ecrit;
  dcl-pi *n;
    num int(10) const;
  end-pi;
  numcli = num;
  nom = 'NOUVEAU';
  write clientsf;
end-proc;

dcl-proc taxe;
  dcl-pi *n packed(7:2);
    base packed(7:2) const;
  end-pi;
  dcl-s t packed(7:2);
  calctax(base : t);
  return t;
end-proc;

dcl-proc jour;
  dcl-pi *n char(10);
    d date(*iso);
  end-pi;
  return %char(d : *iso);
end-proc;

dcl-proc echoue;
  dcl-pi *n;
  end-pi;
  dcl-s a packed(3:0);
  dcl-s b packed(3:0);
  a = 1;
  b = 0;
  a = a / b;
end-proc;

dcl-proc calcremise;
  dcl-pi *n int(10);
    code char(2) const;
    qte int(10) const;
    net int(10) const options(*nopass);
  end-pi;
  return qte;
end-proc;
