"""Original gameplay balance; names describe in-game fictional representations."""
AMMO = [
    dict(id='ammo_9mm', name='9×19 мм', en='9mm rounds', price=4, bundle=32, color='#ebbd65'),
    dict(id='ammo_45', name='.45 ACP', en='.45 ACP rounds', price=5, bundle=24, color='#d99c4b'),
    dict(id='ammo_357', name='.357 Magnum', en='.357 Magnum rounds', price=6, bundle=24, color='#e47655'),
    dict(id='ammo_556', name='5.56×45 мм', en='5.56mm rounds', price=6, bundle=32, color='#a7c56c'),
    dict(id='ammo_762', name='7.62 мм', en='7.62mm rounds', price=7, bundle=24, color='#78b2b2'),
    dict(id='ammo_12g', name='12 калибр', en='12 gauge shells', price=6, bundle=16, color='#c65e5c'),
    dict(id='ammo_308', name='.308 Winchester', en='.308 rounds', price=8, bundle=16, color='#9a9bd1'),
    dict(id='ammo_50', name='.50 BMG', en='.50 BMG rounds', price=12, bundle=8, color='#d5a1d3'),
]
# id, name, ammo, damage (HP per pellet), mag, reload seconds, interval ticks,
# range blocks, spread degrees, price iron, auto, pellets
GROUPS = [
 ('pistol','Пистолеты','Pistols',[
 ('glock17','Glock 17','9mm',5,17,1.7,5,48,1.1,18,False,1),
 ('glock18','Glock 18','9mm',4,19,1.9,2,42,2.0,28,True,1),
 ('m1911','M1911','45',7,7,1.8,6,48,1.0,20,False,1),
 ('usp45','USP .45','45',6,12,1.9,5,52,0.9,24,False,1),
 ('p226','P226','9mm',6,15,1.8,5,54,0.9,22,False,1),
 ('beretta92','Beretta 92','9mm',5,15,1.6,4,48,1.0,19,False,1),
 ('deagle','Desert Eagle','357',12,7,2.2,10,64,1.2,38,False,1),
 ('python','Python','357',13,6,2.6,12,64,0.8,34,False,1),
 ('cz75','CZ 75','9mm',5,16,1.7,4,48,1.0,21,False,1),
 ('five7','Five-Seven','556',5,20,1.9,4,58,0.8,30,False,1),
 ]),
 ('smg','Пистолеты-пулемёты','Submachine guns',[
 ('mp5','MP5','9mm',4,30,2.1,2,48,1.5,40,True,1),
 ('mp7','MP7','9mm',4,40,2.3,2,45,1.8,46,True,1),
 ('ump45','UMP .45','45',6,25,2.4,3,50,1.4,42,True,1),
 ('vector','Vector','45',4,25,2.0,1,38,2.3,52,True,1),
 ('p90','P90','9mm',4,50,2.8,2,48,1.9,58,True,1),
 ('uzi','Uzi','9mm',5,32,2.3,3,42,2.0,32,True,1),
 ('mac10','MAC-10','45',4,30,2.2,2,36,2.7,34,True,1),
 ('bizon','PP-19 Bizon','9mm',4,64,3.0,3,44,2.0,54,True,1),
 ]),
 ('rifle','Штурмовые винтовки','Assault rifles',[
 ('ak47','AK-47','762',8,30,2.7,3,85,1.6,64,True,1),
 ('ak74','AK-74','556',7,30,2.5,3,90,1.2,62,True,1),
 ('m4a1','M4A1','556',6,30,2.3,2,88,1.1,68,True,1),
 ('m16a4','M16A4','556',8,30,2.4,4,100,0.7,66,False,1),
 ('scarh','SCAR-H','762',10,20,2.8,4,100,1.0,80,True,1),
 ('g36c','G36C','556',6,30,2.4,2,80,1.3,65,True,1),
 ('aug','AUG','556',7,30,2.6,3,95,0.9,72,True,1),
 ('famas','FAMAS','556',5,25,2.4,2,80,1.5,58,True,1),
 ('f2000','F2000','556',6,30,2.7,2,82,1.3,70,True,1),
 ('hk416','HK416','556',7,30,2.4,3,96,0.9,76,True,1),
 ('galil','Galil','762',8,35,2.9,4,90,1.4,60,True,1),
 ('tavor','Tavor','556',7,30,2.5,3,88,1.0,71,True,1),
 ]),
 ('shotgun','Дробовики','Shotguns',[
 ('m870','Remington 870','12g',4,8,3.2,18,30,5.5,42,False,8),
 ('mossberg','Mossberg 500','12g',5,6,3.0,20,28,6.0,40,False,8),
 ('benellim4','Benelli M4','12g',4,7,2.9,10,32,5.0,62,False,8),
 ('spas12','SPAS-12','12g',4,8,3.4,14,32,5.2,58,False,9),
 ('aa12','AA-12','12g',3,20,3.8,6,26,6.5,90,True,8),
 ('doublebarrel','Double Barrel','12g',5,2,2.5,8,25,6.0,26,False,10),
 ]),
 ('sniper','Снайперские винтовки','Sniper rifles',[
 ('awp','AWP','308',28,5,3.4,28,160,0.15,112,False,1),
 ('m24','M24','308',25,5,3.0,26,150,0.2,96,False,1),
 ('svd','SVD','762',18,10,2.8,12,130,0.4,88,False,1),
 ('barrett','Barrett M82','50',38,10,3.8,20,180,0.3,160,False,1),
 ('scout','Scout','308',21,10,2.6,22,140,0.25,82,False,1),
 ('mosin','Mosin','762',24,5,3.2,30,145,0.25,68,False,1),
 ('mk14','Mk 14','308',16,20,2.9,8,120,0.6,106,False,1),
 ('vss','VSS','9mm',11,10,2.5,5,90,0.5,84,True,1),
 ]),
 ('lmg','Пулемёты','Machine guns',[
 ('m249','M249','556',6,100,5.0,2,90,2.0,128,True,1),
 ('pkm','PKM','762',9,100,5.5,3,105,2.2,144,True,1),
 ('rpk','RPK','762',8,75,4.1,4,95,1.8,114,True,1),
 ('mg42','MG 42','762',6,100,5.8,1,85,3.0,152,True,1),
 ('m60','M60','762',10,100,5.2,4,110,1.9,140,True,1),
 ('negev','Negev','556',6,150,6.0,2,90,2.4,156,True,1),
 ]),
]
def catalog():
    weapons=[]
    for category,ru,en,rows in GROUPS:
        for row in rows:
            id,name,ammo,damage,mag,reload,interval,range_,spread,price,auto,pellets=row
            weapons.append(dict(id=id,name=name,category=category,ammo='ammo_'+ammo,damage=damage,magazine=mag,reloadTicks=round(reload*20),interval=interval,range=range_,spread=spread,price=price,automatic=auto,pellets=pellets))
    assert len(weapons)==50
    return dict(name='Guns and Hunts',version=[1,0,0],ammo=AMMO,categories=[dict(id=c,name=r,en=e) for c,r,e,_ in GROUPS],weapons=weapons)
if __name__=='__main__':
    import json,pathlib
    pathlib.Path('data/catalog.json').write_text(json.dumps(catalog(),ensure_ascii=False,indent=2)+'\n')
