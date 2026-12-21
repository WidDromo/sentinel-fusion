-- Local read-only Studio plugin. Set credentials as plugin settings at pairing time.
local Run=game:GetService("RunService")
if not Run:IsEdit() or tostring(game.PlaceId)~=plugin:GetSetting("LinkPlace") then return end
local Http=game:GetService("HttpService")
local Editor=game:GetService("ScriptEditorService")
local base="http://localhost:47837"
local secret=plugin:GetSetting("LinkClient")
local proof=plugin:GetSetting("LinkServer")
if not secret or not proof then return end
local active=true
local version=1
local sent=0
local session=Http:GenerateGUID(false)
local seq=0
local old={}
local watched={}
local order=setmetatable({},{__mode='k'})
local serial=0
local cache=setmetatable({},{__mode="k"})
local handles={}
local function dirty() version+=1 end
local function watch(obj)
 if not obj:IsA("LuaSourceContainer") or obj:IsA("CoreScript") or watched[obj] then return end
 if not order[obj] then serial+=1 order[obj]=serial end
 watched[obj]={obj:GetPropertyChangedSignal("Source"):Connect(function() cache[obj]=nil dirty() end),obj.AncestryChanged:Connect(dirty),obj:GetPropertyChangedSignal("Name"):Connect(dirty)}
 dirty()
end
local function remove(obj)
 if not watched[obj] then return end
 for _,con in watched[obj] do con:Disconnect() end
 watched[obj]=nil
 dirty()
end
for _,name in {"Workspace","StarterGui","StarterPlayer","StarterPack","ServerStorage","ServerScriptService","ReplicatedStorage","ReplicatedFirst","Lighting","SoundService","Teams","TextChatService","MaterialService"} do
 local root=game:GetService(name)
 table.insert(handles,root.DescendantAdded:Connect(watch))
 table.insert(handles,root.DescendantRemoving:Connect(remove))
 for _,obj in root:GetDescendants() do watch(obj) end
end
table.insert(handles,Editor.TextDocumentDidChange:Connect(function(doc) local obj=doc:GetScript() if obj then cache[obj]=nil dirty() end end))
plugin.Unloading:Connect(function()
 active=false
 for _,con in handles do con:Disconnect() end
 for obj in watched do remove(obj) end
end)
local function request(data)
 local result=Http:RequestAsync(data)
 assert(result.Success,"Local connection failed")
 return Http:JSONDecode(result.Body)
end
local function sync()
 local hello=request({Url=base.."/hello",Method="GET"})
 assert(hello.proof==proof,"Server mismatch")
 local full=hello.session~=session or hello.seq~=seq or sent==0
 if full then seq=0 end
 local target=version
 local current={}
 local items={}
 local size=0
 local function send(commit)
  assert(active and Run:IsEdit())
  local body={place=tostring(game.PlaceId),session=session,seq=seq+1,begin=full and seq==0,full=full,commit=commit,items=items}
  local reply=request({Url=base.."/sync",Method="POST",Headers={["Content-Type"]="application/json",["X-Sentinel"]=secret},Body=Http:JSONEncode(body)})
  assert(reply.seq==seq+1)
  seq+=1 items={} size=0
 end
 local function push(item)
  local n=#(item.source or "")+#item.name+#item.id+40
  if size+n>340000 and #items>0 then send(false) end
  size+=n table.insert(items,item)
 end
 if full or sent~=target then
  local counts={}
  local ordered={}
  for obj in watched do table.insert(ordered,obj) end
  table.sort(ordered,function(a,b) local x,y=a:GetFullName(),b:GetFullName() if x==y then return order[a]<order[b] end return x<y end)
  for _,obj in ordered do
   local name=obj:GetFullName()
   if obj.Parent and not name:match("^ServerStorage%.Respaldos%.") and not name:match("^ServerStorage%.Cuarentena%.") then
    local key=name..":"..obj.ClassName
    counts[key]=(counts[key] or 0)+1
    local id=key..":"..counts[key]
    local source=cache[obj] or Editor:GetEditorSource(obj)
    cache[obj]=source
    current[id]={name=name,source=source}
    if full or not old[id] or source~=old[id].source then push({id=id,name=name,source=source}) end
   end
  end
  if not full then
   for id,item in old do if not current[id] then push({id=id,name=item.name,removed=true}) end end
  end
  send(true)
  old=current sent=target
 else
  send(false)
 end
end
local delay=1
while active and Run:IsEdit() do
 local ok,err=pcall(sync) script:SetAttribute("State",ok and "OK" or tostring(err):sub(-200))
 if ok then delay=1 else delay=math.min(12,delay*2) sent=0 end
 local untilTime=os.clock()+(ok and 7 or delay)
 repeat task.wait(.65) until not active or (ok and sent~=version) or os.clock()>untilTime
end
