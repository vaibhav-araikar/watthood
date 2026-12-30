import { useEffect, useReducer, useState } from 'react';
import { AppState, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DriveArt, Icon, Mark } from './Art';
import {
  active, canShowGate, clock, filters, matches, palette as c, price, slots, transition,
  type Charger, type Filter, type Hour, type Request,
} from './demo';

type Page = 'explore' | 'bookings' | 'host';
const titles = { explore: 'Explore', bookings: 'Bookings', host: 'Host' } as const;
const states = { requested: 'Awaiting host', confirmed: 'Confirmed', rejected: 'Declined', cancelled: 'Cancelled' };
const tabs: Page[] = ['explore', 'bookings', 'host'];
const demoHour = 9;

function Button({ label, action, kind = 'main' }: {
  label: string; action: () => void; kind?: 'main' | 'alt' | 'danger';
}) {
  return <Pressable accessibilityRole="button" onPress={action}
    style={({pressed})=>[s.button,kind !== 'main' && s.alt,pressed && s.pressed]}>
    <Text style={[s.buttonLabel, kind !== 'main' && {color:kind === 'danger' ? c.danger : c.mint}]}>{label}</Text>
  </Pressable>;
}

function Chip({label, selected, action}: {label: string; selected: boolean; action: () => void}) {
  return <Pressable accessibilityState={{selected}} accessibilityRole="button" onPress={action}
    style={({pressed})=>[s.chip,selected && s.chosen,pressed && s.pressed]}>
    <Text style={[s.small, {color:selected ? c.mint : c.muted}]}>{label}</Text>
  </Pressable>;
}

function Station({station}: {station: Charger}) {
  return <View style={s.row}>
    <View style={s.tile}><Icon name={station.type === 'AC' ? 'plug' : 'bolt'} size={25}/></View>
    <View style={s.grow}>
      <Text style={s.sub}>{station.name}</Text>
      <Text style={s.small}>{station.area} · ~{station.km} km</Text>
    </View>
    <View style={{alignItems:'flex-end'}}>
      <Text style={s.rate}>{price(station.paise)}</Text>
      <Text style={s.small}>per kWh</Text>
    </View>
  </View>;
}
function Power({station}: {station: Charger}) {
  return <Text style={s.body}>{station.plug}  ·  {station.kw} kW  ·  {station.type}</Text>;
}
function Privacy({children}: {children: string}) {
  return <View style={s.row}>
    <Icon name="lock" color={c.muted} size={17}/>
    <Text style={[s.small,s.grow]}>{children}</Text>
  </View>;
}
function RequestCard({booking, host, go, send}: {
  booking: Request; host: boolean; go: (page: Page) => void; send: (action: Parameters<typeof transition>[1]) => void;
}) {
  const [show, setShow] = useState(false);
  useEffect(()=>{
    if (!show) return;
    const timer = setTimeout(()=>setShow(false),30000);
    const listener = AppState.addEventListener('change', state=>{ if (state !== 'active') setShow(false); });
    return ()=>{clearTimeout(timer);listener.remove();};
  },[show]);
  const {revision,charger,start,status} = booking;
  const open = active(booking);
  const canReveal = canShowGate(booking, host ? 'host' : 'driver', demoHour);
  return <View style={s.group}>
    <View style={s.card}>
      <View style={s.row}>
        <Icon name={status === 'confirmed' ? 'check' : 'time'} size={18} color={open ? c.green : c.muted}/>
        <Text accessibilityLiveRegion="polite" style={[s.flag,{color:open ? c.green : c.muted}]}>{states[status]}</Text>
      </View>
      <Station station={charger}/>
      <Power station={charger}/>
      <View style={s.line}/>
      <Text style={s.sub}>{clock(start)} – {clock(start+1)} IST</Text>
      <Text style={s.body}>Sample day · 1 hour · No payment</Text>
      {host && status === 'requested' && <>
        <Button label="Accept request" action={()=>send({kind:'accept',actor:'host',revision})}/>
        <Button label="Decline" kind="alt" action={()=>send({kind:'reject',actor:'host',revision})}/>
      </>}
      {!host && status === 'requested' && <>
        <Privacy>Only the approximate area is visible until approval and the access window.</Privacy>
        <Button label="Review as host" action={()=>go('host')}/>
      </>}
      {canReveal && <>
        <Privacy>Available to the booked driver from 24 hours before the start until the end of the slot.</Privacy>
        {show && <Text style={s.sub}>Sample entrance · Gate B, green bay. Hides in 30 seconds.</Text>}
        <Button label={show ? 'Hide entrance' : 'Show sample entrance'} action={()=>setShow(value=>!value)}/>
      </>}
      {host && status !== 'requested' && <Button label="View as driver" action={()=>go('bookings')}/>}
      {open && (!host || status === 'confirmed') && <Button label="Cancel demo booking" kind="danger"
        action={()=>send({kind:'cancel',actor:host?'host':'driver',revision})}/>}
      {!open && <Button label="Explore chargers" kind="alt" action={()=>go('explore')}/>}
    </View>
    <Text style={s.small}>The demo lets you switch roles on one device. All bookings disappear when you reload.</Text>
  </View>;
}

export default function Preview() {
  const [page,setPage] = useState<Page>('explore');
  const [filter,setFilter] = useState<Filter>('All');
  const [station,setStation] = useState<Charger|null>(null);
  const [hour,setHour] = useState<Hour>(10);
  const [booking,send] = useReducer(transition,null);
  function go(next: Page) { setStation(null); setPage(next); }
  useEffect(()=>{
    const sub = BackHandler.addEventListener('hardwareBackPress', ()=>{
      if (station || page !== 'explore') {go('explore');return true;}
      return false;
    });
    return ()=>sub.remove();
  },[station,page]);
  return <SafeAreaView style={s.screen}>
    <View style={s.frame}>
      <View style={s.header}>
        <View style={s.row}><Mark/><Text style={s.logo}>WattHood</Text></View>
        <Text style={s.badge}>OFFLINE DEMO</Text>
      </View>
      <ScrollView key={station?.id ?? page} style={s.grow} contentContainerStyle={s.content}>
        {page === 'explore' && !station && <>
          <View style={s.hero}>
            <View style={s.row}><Icon name="pin" size={17}/><Text style={s.flag}>MUMBAI  /  SAMPLE AREA</Text></View>
            <Text style={s.title}>Find a charger</Text>
            <DriveArt/>
          </View>
          <View style={s.spread}>
            <Text style={s.heading}>Nearby</Text>
            <Text style={s.small}>{matches(filter).length} sample chargers</Text>
          </View>
          <View style={s.wrap}>
            {filters.map(item=><Chip key={item} label={item} selected={filter===item} action={()=>setFilter(item)}/>)}
          </View>
          {matches(filter).map(item=><Pressable key={item.id} accessibilityRole="button"
            accessibilityLabel={item.name+', '+item.plug+', '+price(item.paise)+' per kWh, view times'}
            style={({pressed})=>[s.card,pressed && s.pressed]} onPress={()=>{setHour(10);setStation(item);}}>
            <Station station={item}/>
            <View style={s.spread}><Power station={item}/><Icon name="next" size={18}/></View>
          </Pressable>)}
          <Privacy>Illustrative locations. This demo never requests your GPS or phone number.</Privacy>
        </>}
        {page === 'explore' && station && <>
          <Pressable style={s.back} onPress={()=>go('explore')} accessibilityRole="button">
            <Icon name="back"/><Text style={s.sub}>Nearby chargers</Text>
          </Pressable>
          <View style={s.card}>
            <Station station={station}/>
            <Power station={station}/>
            <View style={s.line}/>
            <Text style={s.heading}>Choose a time</Text>
            <Text style={s.body}>Sample day · 1 hour · IST</Text>
            <View style={s.wrap}>{slots.map(t=><Chip key={t} label={clock(t)} selected={hour===t} action={()=>setHour(t)}/>)}</View>
            <Text style={s.body}>Listed rate per kWh. The final amount depends on metered energy.</Text>
            <Privacy>Exact entrance stays hidden until the host accepts and the access window opens.</Privacy>
            {active(booking) ? <>
              <Text style={s.body}>Finish or cancel your current demo request first.</Text>
              <Button label="Open booking" action={()=>go('bookings')}/>
            </> : <Button label="Request demo slot" action={()=>{
              send({kind:'request',actor:'driver',id:station.id,start:hour});go('bookings');
            }}/>}
          </View>
        </>}
        {page !== 'explore' && <>
          <Text style={s.title}>{page==='host' ? 'Host requests' : 'My bookings'}</Text>
          {booking ? <RequestCard key={page+booking.revision} booking={booking} host={page==='host'} go={go} send={send}/>
           : <View style={s.card}>
              <DriveArt/><Text style={s.heading}>{page==='host'?'No requests yet':'No bookings yet'}</Text>
              <Text style={s.body}>Pick a charger and request a sample time to try the driver and host views.</Text>
              <Button label="Explore chargers" action={()=>go('explore')}/>
            </View>}
        </>}
        <Text style={s.credit}>A product by Airnet</Text>
      </ScrollView>
      <View style={s.tabs}>
        {tabs.map(t=><Pressable key={t} accessibilityRole="tab" accessibilityState={{selected:page===t}}
          onPress={()=>go(t)} style={({pressed})=>[s.tab,pressed && s.pressed]}>
          <Icon name={t} size={23} color={page===t?c.green:c.muted}/>
          <Text style={[s.small,{color:page===t?c.green:c.muted,fontWeight:'600'}]}>{titles[t]}</Text>
        </Pressable>)}
      </View>
    </View>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  screen:{flex:1,backgroundColor:c.bg},frame:{flex:1,width:'100%',maxWidth:550,alignSelf:'center'},
  grow:{flex:1,minWidth:0},content:{paddingHorizontal:16,paddingTop:4,paddingBottom:22,gap:13},
  row:{flexDirection:'row',gap:9,alignItems:'center'},
  spread:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6,flexWrap:'wrap'},
  header:{paddingHorizontal:17,paddingVertical:16,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'},
  logo:{fontWeight:'800',fontSize:22,color:c.text,letterSpacing:-0.8},
  badge:{color:c.mint,fontSize:10,fontWeight:'700',letterSpacing:0.8,paddingVertical:6,paddingHorizontal:9,borderRadius:20,backgroundColor:c.raised},
  hero:{borderRadius:23,backgroundColor:'#112D20',paddingTop:18,paddingHorizontal:18,borderColor:'#24553B',borderWidth:1,gap:5},
  title:{fontSize:30,letterSpacing:-1,fontWeight:'800',color:c.text},
  heading:{fontSize:21,fontWeight:'700',color:c.text,letterSpacing:-0.4},
  sub:{fontSize:16,fontWeight:'700',color:c.text},rate:{fontSize:17,fontWeight:'800',color:c.mint},
  flag:{fontSize:11,color:c.mint,fontWeight:'700',letterSpacing:1.1},
  small:{fontSize:12,lineHeight:17,color:c.muted},body:{fontSize:14,lineHeight:20,color:c.muted},
  group:{gap:14},wrap:{flexDirection:'row',flexWrap:'wrap',gap:7},
  chip:{minHeight:44,paddingHorizontal:11,borderWidth:1,borderRadius:22,borderColor:c.line,justifyContent:'center',alignItems:'center'},
  chosen:{borderColor:c.green,backgroundColor:c.raised},pressed:{opacity:0.66},
  card:{gap:14,padding:16,backgroundColor:c.card,borderWidth:1,borderColor:c.line,borderRadius:18},
  tile:{width:44,height:46,borderRadius:13,alignItems:'center',justifyContent:'center',backgroundColor:c.raised},
  button:{minHeight:50,alignItems:'center',justifyContent:'center',padding:12,borderRadius:13,backgroundColor:c.green},
  alt:{backgroundColor:c.surface,borderWidth:1,borderColor:c.line},
  buttonLabel:{fontSize:15,fontWeight:'700',color:c.bg,textAlign:'center'},
  back:{minHeight:44,flexDirection:'row',gap:9,alignItems:'center'},
  line:{height:1,backgroundColor:c.line},
  tabs:{flexDirection:'row',borderTopWidth:1,borderTopColor:c.line,backgroundColor:c.surface},
  tab:{flex:1,minHeight:70,gap:4,justifyContent:'center',alignItems:'center',paddingVertical:8},
  credit:{textAlign:'center',fontSize:12,color:c.muted,marginTop:5},
});
