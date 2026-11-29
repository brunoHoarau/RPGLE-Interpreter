dcl-ds client_t qualified;
  num int(10);
end-ds;
dcl-proc prend;
  dcl-pi *n;
    c likeds(client_t);
  end-pi;
end-proc;
