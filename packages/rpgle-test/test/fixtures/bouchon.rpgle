dcl-s cumule packed(7:2);

dcl-proc taxe;
  dcl-pi *n packed(7:2);
    base packed(7:2) const;
  end-pi;
  return base * 0.2;
end-proc;

dcl-proc majore;
  dcl-pi *n;
    total packed(7:2);
  end-pi;
  total += 1;
end-proc;

dcl-proc facture;
  dcl-pi *n packed(7:2);
    ht packed(7:2) const;
  end-pi;
  dcl-s tot packed(7:2);
  tot = ht + taxe(ht);
  majore(tot);
  cumule += tot;
  return tot;
end-proc;
