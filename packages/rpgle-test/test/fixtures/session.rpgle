dcl-f clients usage(*update : *output) keyed;
dcl-pr calctax extpgm('CALCTAX');
  base packed(7:2) const;
  taxe packed(7:2);
end-pr;
dcl-s total packed(7:2);

dcl-proc compte;
  dcl-pi *n packed(7:2);
    pas packed(7:2) const;
  end-pi;
  dcl-s t packed(7:2);
  total += pas;
  calctax(total : t);
  dsply total;
  return total;
end-proc;

dcl-proc ecrit;
  dcl-pi *n;
    num int(10) const;
  end-pi;
  numcli = num;
  nom = 'NOUVEAU';
  write clientsf;
end-proc;

dcl-proc echoue;
  dcl-pi *n;
  end-pi;
  dcl-s a packed(3:0);
  dcl-s b packed(3:0);
  total += 1;
  a = 1;
  b = 0;
  a = a / b;
end-proc;
