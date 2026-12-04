dcl-ds info psds;
  pgm *proc;
  jname char(10) pos(244);
  juser char(10) pos(254);
end-ds;
dsply %trim(pgm);
dsply %trim(jname);
dsply %trim(juser);
return;
