import urllib.request, json, time, datetime, sys
url = 'https://rpc.onyx.testnets.gno.land:443'
payload = json.dumps({'jsonrpc':'2.0','id':1,'method':'status','params':{}}).encode()
attempt = 0
while True:
    attempt += 1
    try:
        req = urllib.request.Request(url, data=payload, headers={'Content-Type':'application/json','User-Agent':'lintel-build/1.0'})
        with urllib.request.urlopen(req, timeout=25) as response:
            body = response.read(1000).decode(errors='replace')
        print(f'RPC_READY attempt={attempt} time={datetime.datetime.now(datetime.UTC).isoformat()} body={body}', flush=True)
        sys.exit(0)
    except Exception as exc:
        print(f'RPC_RETRY attempt={attempt} time={datetime.datetime.now(datetime.UTC).isoformat()} error={type(exc).__name__}: {exc}', flush=True)
        time.sleep(20)
